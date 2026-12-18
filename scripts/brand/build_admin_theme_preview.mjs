import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const adminRoot = path.join(root, 'apps/admin');
const destination = path.join(root, 'deliverables/html/SILVER_MEDICAL_ADMIN_THEME.html');

const bundle = await build({
  root: adminRoot,
  base: './',
  mode: 'theme',
  build: {
    write: false,
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

const entry = bundle.output.find(file => file.type === 'chunk' && file.isEntry);
const css = bundle.output.find(file => file.type === 'asset' && file.fileName.endsWith('.css'));
const document = bundle.output.find(file => file.fileName === 'index.html');
if (!entry || !css || !document || bundle.output.length !== 3) {
  throw new Error('The offline preview expects one script, one stylesheet and one HTML entry.');
}

const packageDirs = new Set();
for (const [id, info] of Object.entries(entry.modules)) {
  if (info.renderedLength === 0) continue;
  const normalized = id.replaceAll('\\', '/').replace(/^\0/, '');
  const match = normalized.match(/^(.*\/node_modules\/(?:@[^/]+\/)?[^/?]+)/);
  if (match) packageDirs.add(match[1]);
}
const licences = [];
for (const dir of [...packageDirs].sort()) {
  const name = dir.split('/node_modules/').at(-1);
  const files = (await readdir(dir)).filter(file => /^(licen[cs]e|copyrightnotice)(?:\.|$)/i.test(file)).sort();
  if (!files.length && name === 'react-remove-scroll-bar') {
    // The 2.3.8 tarball omits its upstream LICENSE. The sibling package uses the same MIT terms.
    // https://github.com/theKashey/react-remove-scroll-bar/blob/master/LICENSE
    const mit = await readFile(path.join(root, 'node_modules/react-remove-scroll/LICENSE'), 'utf8');
    licences.push(name + '\n' + mit.replace(/^Copyright .*$/m, 'Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>'));
    continue;
  }
  if (!files.length) throw new Error('No licence notice found for bundled package ' + name);
  for (const file of files) licences.push(name + '\n' + (await readFile(path.join(dir, file), 'utf8')).trim());
}
const fonts = [
  ['Manrope', 'apps/storefront/public/fonts/manrope-LICENSE.txt'],
  ['Cormorant Garamond', 'apps/storefront/public/fonts/cormorantgaramond-LICENSE.txt'],
];
for (const [name, file] of fonts) licences.push(name + '\n' + (await readFile(path.join(root, file), 'utf8')).trim());

// Data-URL modules run from file:// and keep embedded script syntax outside the HTML parser.
const inlineScript = 'data:text/javascript;base64,' + Buffer.from(entry.code).toString('base64');
const html = document.source
  .replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/, () =>
    '<script type="module" src="' + inlineScript + '"></script>')
  .replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/, () =>
    '<style>' + css.source + '</style>')
  .replace('</body>', () =>
    '<script type="text/plain" id="third-party-notices">\n' + licences.join('\n\n') + '\n</script>\n  </body>');

if (html.includes(entry.fileName) || html.includes(css.fileName)) {
  throw new Error('An external script or stylesheet remains in the HTML entry.');
}
await writeFile(destination, html);
console.log('Saved ' + path.relative(root, destination) + ' (' + Buffer.byteLength(html) + ' bytes)');

