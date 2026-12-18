import { apiBase, connected } from '../../../../features/connected/server';

const shopperRoute = /^(?:catalog\/(?:products(?:\/[A-Za-z0-9._-]+)?|feed)|media\/[A-Za-z0-9._-]+|account\/(?:session|register|verify|verification-code|login|logout|forgot|reset|addresses|professional|orders)|delivery\/options|checkout\/(?:quote|methods)|orders(?:\/(?:track|[A-Za-z0-9_-]+(?:\/(?:payment(?:\/confirm)?|return|documents))?))?)$/;

async function proxy(request: Request, { params }: { params: Promise<{path: string[]}> }) {
  const segments = (await params).path;
  const path = segments.join('/');
  if (!connected() || segments.some(segment=>segment === '.' || segment === '..' || segment.includes('/')) || !shopperRoute.test(path)) return Response.json({ error: 'Not found' }, { status: 404 });
  const source = new URL(request.url);
  const headers = new Headers();
  const mutation = !['GET','HEAD'].includes(request.method);
  const media = !mutation && path.startsWith('media/');
  const validator = request.headers.get('if-none-match');
  if (media && validator) headers.set('if-none-match', validator);
  if (mutation) {
    const host = request.headers.get('host');
    const origin = request.headers.get('origin');
    const trustedOrigin=process.env.SILVER_STOREFRONT_ORIGIN;
    const sameHost = host && (origin === source.protocol+'//'+host || (trustedOrigin === 'https://'+host && origin===trustedOrigin));
    if (!sameHost || request.headers.get('sec-fetch-site') === 'cross-site') {
      return Response.json({ error: 'Request origin rejected' }, { status: 403 });
    }
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return Response.json({ error: 'JSON required' }, { status: 415 });
    headers.set('content-type','application/json');
  }
  const cookie = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith('sm_customer='));
  if (cookie) headers.set('cookie', cookie);
  const token = request.headers.get('x-order-token');
  if (token) headers.set('x-order-token',token);
  try {
    let body:string|undefined;
    if (mutation) {
      const chunks:Uint8Array[]=[];
      const reader=request.body?.getReader();
      let size=0;
      if (reader) {
        for (;;) {
          const {done,value}=await reader.read();
          if (done) break;
          size+=value.byteLength;
          if (size>131072) {await reader.cancel();return Response.json({error:'Request too large'},{status:413});}
          chunks.push(value);
        }
      }
      const bytes=new Uint8Array(size);
      let offset=0;
      for (const chunk of chunks) {bytes.set(chunk,offset);offset+=chunk.byteLength;}
      body=new TextDecoder().decode(bytes);
    }
    const upstream = await fetch(apiBase() + '/' + path + source.search, {
      method: request.method, headers, body, cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000),
    });
    const result = new Headers({'cache-control':'no-store','x-content-type-options':'nosniff'});
    for (const name of ['content-type','content-disposition','retry-after']) {
      const value = upstream.headers.get(name);
      if (value) result.set(name,value);
    }
    const imageValidator = media && upstream.headers.get('etag');
    if (imageValidator && (upstream.status === 304 || upstream.headers.get('content-type') === 'image/webp')) {
      result.set('etag', imageValidator);
      result.set('cache-control', 'public, no-cache');
    }
    for (const value of upstream.headers.getSetCookie()) if (value.startsWith('sm_customer=')) result.append('set-cookie',value);
    return new Response(upstream.body, { status:upstream.status, headers:result });
  } catch {
    return Response.json({error:'The store service is temporarily unavailable. Please try again.'}, {status:503});
  }
}
export { proxy as GET, proxy as POST, proxy as PUT };
