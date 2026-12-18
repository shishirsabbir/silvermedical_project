import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [origin,toolDir,chrome,output,repeats='3',onlyRoute]=process.argv.slice(2);
if (!origin || !toolDir || !chrome || !output || !['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname)) {
  throw Error('Usage: node scripts/ops/performance-audit.mjs LOCAL_STORE QA_NPM_PREFIX CHROME_PATH OUTPUT_JSON [REPEATS]');
}
const count=Number(repeats);
if (!Number.isInteger(count) || count<1 || count>9) throw Error('Choose one to nine repeats');
const requireTool=createRequire(pathToFileURL(resolve(toolDir,'package.json')));
const load=path=>import(pathToFileURL(path).href);
const {default:lighthouse}=await load(requireTool.resolve('lighthouse'));
const {default:desktop}=await load(join(dirname(requireTool.resolve('lighthouse')),'config','desktop-config.js'));
const {default:puppeteer}=await load(requireTool.resolve('puppeteer-core'));
const browser=await puppeteer.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-first-run']});
const runs=[];
const routes={Homepage:'/',Search:'/shop?q=gloves',Product:'/products/gloves',Checkout:'/checkout'};
try {
  for (let trial=1;trial<=count;trial++) {
    for (const [label,route] of Object.entries(routes)) {
      if (onlyRoute && label!==onlyRoute) continue;
      for (const profile of ['mobile','desktop']) {
        const context=await browser.createBrowserContext();
        try {
          const page=await context.newPage();
          await page.setRequestInterception(true);
          page.on('request',request=>{
            const url=new URL(request.url());
            const allowed=['data:','blob:','about:'].includes(url.protocol) || url.hostname===new URL(origin).hostname;
            (allowed?request.continue():request.abort()).catch(()=>{});
          });
          if (label==='Checkout') {
            await page.goto(origin+'/robots.txt');
            await page.evaluate(()=>localStorage.setItem('silver.connected.bag.guest',JSON.stringify({cart:{'SM-CS-201-M':1},saved:[]})));
            await page.goto('about:blank');
          }
          const flags={logLevel:'error',onlyCategories:['performance','seo'],output:'json',disableStorageReset:label==='Checkout'};
          const result=await lighthouse(origin+route,flags,profile==='desktop'?desktop:undefined,page);
          const report=result.lhr;
          if (report.runtimeError) throw Error(report.runtimeError.message);
          const stats={};
          for (const id of ['largest-contentful-paint','first-contentful-paint','total-blocking-time','cumulative-layout-shift','speed-index','total-byte-weight']) {
            stats[id]=report.audits[id]?.numericValue??null;
          }
          if (label==='Checkout') {
            try {await page.waitForFunction(()=>document.body.innerText.includes('Delivery address'),{timeout:4000});}
            catch {throw Error('Expected a populated checkout at '+page.url()+'; heading '+await page.evaluate(()=>document.querySelector('h1')?.textContent));}
          }
          const notices=report.categories.seo.auditRefs.filter(a=>a.weight>0 && report.audits[a.id].score===0).map(a=>a.id);
          const row={label,profile,trial,lighthouse:report.lighthouseVersion,chrome:await browser.version(),
            performance:Math.round(report.categories.performance.score*100),seo:Math.round(report.categories.seo.score*100),stats,seoFailures:notices};
          const insights=Object.values(report.audits).filter(a=>a.metricSavings?.LCP>100).sort((a,b)=>b.metricSavings.LCP-a.metricSavings.LCP);
          row.lcpOpportunities=insights.slice(0,4).map(a=>({id:a.id,savingsMs:a.metricSavings.LCP}));
          row.lcpBreakdown=report.audits['lcp-breakdown-insight']?.details?.items?.[0];
          runs.push(row);
          console.log(profile,label,trial,'performance',row.performance,'SEO',row.seo,'LCP',Math.round(stats['largest-contentful-paint']));
          await mkdir(dirname(resolve(output)),{recursive:true});
          await writeFile(output,JSON.stringify(runs,null,2)+'\n');
        } finally {await context.close();}
      }
    }
  }
} finally {await browser.close();}
