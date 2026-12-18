import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, realpath, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir, userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createConnection, createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const windows = process.platform === 'win32';
const workspaceKey = createHash('sha256').update(windows ? root.toLowerCase() : root).digest('hex').slice(0, 24);
const endpoint = windows
  ? '\\\\.\\pipe\\silver-medical-dev-' + workspaceKey
  : join(tmpdir(), 'silver-dev-' + userInfo().uid + '-' + workspaceKey + '.sock');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function existingStack() {
  return new Promise((resolve, reject) => {
    const connection = createConnection(endpoint);
    connection.setEncoding('utf8');
    connection.setTimeout(65000, () => connection.destroy(new Error('The existing development stack is still starting.')));
    let message = '';
    connection.on('data', (chunk) => { message += chunk; });
    connection.once('error', reject);
    connection.once('end', () => {
      try { resolve(JSON.parse(message)); }
      catch { reject(new Error('The existing development stack stopped during startup.')); }
    });
  });
}

let startup;
const waiting = new Set();
const coordinator = createServer((socket) => {
  socket.on('error', () => {});
  if (startup) socket.end(JSON.stringify(startup));
  else {
    waiting.add(socket);
    socket.once('close', () => waiting.delete(socket));
  }
});

try {
  await listen(coordinator);
} catch (error) {
  if (error.code !== 'EADDRINUSE') throw error;
  let existing;
  try {
    existing = await existingStack();
  } catch (probeError) {
    // A Windows pipe disappears when its owner exits. Unix may leave a
    // socket file after an abrupt exit, so recover it after a refused dial.
    if (windows || probeError.code !== 'ECONNREFUSED') throw probeError;
    const stale = await lstat(endpoint);
    if (!stale.isSocket() || stale.uid !== userInfo().uid) throw probeError;
    await unlink(endpoint);
    await listen(coordinator);
  }
  if (existing) {
    if (existing.error) {
      console.error(existing.error);
      process.exit(1);
    }
    console.log('Silver Medical is already running for this workspace.');
    console.log(existing.urls);
    process.exit(0);
  }
}
function announce(result) {
  startup = result;
  for (const socket of waiting) socket.end(JSON.stringify(result));
  waiting.clear();
}

const selected = new Set();
// Windows can allow a specific address to bind alongside an existing wildcard
// listener. Check whether localhost already serves a different project as well.
async function isServingLocalhost(port) {
  return new Promise((resolve) => {
    const probe = createConnection({ host: 'localhost', port });
    const finish = (answer) => {
      probe.destroy();
      resolve(answer);
    };
    probe.once('connect', () => finish(true));
    probe.once('error', () => finish(false));
    probe.setTimeout(500, () => finish(false));
  });
}
function canBind(host, port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (error) => {
      if (['EADDRINUSE', 'EACCES'].includes(error.code)) return resolve(false);
      if (host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code)) return resolve(true);
      reject(error);
    });
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
}
async function pickPort(explicit, base) {
  const first = explicit === undefined ? base : Number(explicit);
  if (!Number.isInteger(first) || first < 1 || first > 65535) throw Error('Invalid development port.');
  for (let port = first; port <= Math.min(65535, first + (explicit === undefined ? 40 : 0)); port++) {
    if (selected.has(port)) continue;
    const free =
      !(await isServingLocalhost(port)) && (await canBind('127.0.0.1', port)) && (await canBind('::1', port));
    if (free) {
      selected.add(port);
      return String(port);
    }
  }
  throw Error('No available development port starting at ' + first + '.');
}
const children = [];
let stopped = false;
function stop(code, reason = 'The development stack stopped before it was ready.') {
  if (stopped) return;
  stopped = true;
  announce({ error: reason });
  const running = children.filter(child => child.pid && child.exitCode === null && child.signalCode === null);
  let remaining = running.length;
  if (!remaining) coordinator.close();
  for (const child of running) {
    child.once('close', () => {
      remaining -= 1;
      if (!remaining) coordinator.close();
    });
    if (windows)
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else child.kill('SIGTERM');
  }
  process.exitCode = code;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop(0));
async function waitUntilReady(url) {
  const deadline = Date.now() + 60000;
  while (!stopped && Date.now() < deadline) {
    try {
      const result = await fetch(url, { signal: AbortSignal.timeout(2500) });
      await result.body?.cancel();
      if (result.ok) return true;
    } catch {}
    await pause(250);
  }
  return false;
}

async function launch() {
  const apiPort = await pickPort(process.env.SILVER_API_PORT, 4100);
  const shopPort = await pickPort(process.env.SILVER_SHOP_PORT, 3000);
  const adminPort = await pickPort(process.env.SILVER_ADMIN_PORT, 5173);
  if (stopped) return;
  const api = 'http://127.0.0.1:' + apiPort;
  const shop = 'http://127.0.0.1:' + shopPort;
  const admin = 'http://127.0.0.1:' + adminPort;
  const storefrontDirectory = resolve(root, 'apps/storefront');
  const adminDirectory = resolve(root, 'apps/admin');
  const next = createRequire(resolve(storefrontDirectory, 'package.json')).resolve('next/dist/bin/next');
  const vitePackage = createRequire(resolve(adminDirectory, 'package.json')).resolve('vite/package.json');
  const vite = resolve(dirname(vitePackage), 'bin/vite.js');
  const env = {
    ...process.env,
    SILVER_COMMERCE_API_URL: api,
    SILVER_API_URL: api,
    API_URL: api,
    SILVER_STOREFRONT_ORIGIN: shop,
    SILVER_ORIGINS:
      process.env.SILVER_ORIGINS ||
      [shopPort, adminPort].flatMap((p) => ['http://localhost:' + p, 'http://127.0.0.1:' + p]).join(','),
  };
  function start(label, path, args = [], cwd = root, extra = {}, nodeArgs = []) {
    const child = spawn(process.execPath, [...nodeArgs, resolve(root, path), ...args], {
      cwd,
      env: { ...env, ...extra },
      stdio: 'inherit',
      windowsHide: true,
    });
    children.push(child);
    child.once('error', (err) => {
      const reason = label + ' failed to start: ' + err.message;
      console.error(reason);
      stop(1, reason);
    });
    child.once('exit', (code) => {
      if (!stopped) {
        const reason = label + ' stopped (' + code + ').';
        console.error(reason);
        stop(code || 1, reason);
      }
    });
  }
  start('API', 'apps/api/src/server.mjs', [], root, { PORT: apiPort, HOST: '127.0.0.1' }, [
    '--watch', '--watch-preserve-output',
  ]);
  if (!await waitUntilReady(api + '/api/v1/health')) {
    if (!stopped) throw new Error('The development API did not become ready.');
    return;
  }
  start('Worker', 'apps/worker/src/worker.mjs');
  start('Storefront', next, ['dev', '--hostname', '127.0.0.1', '--port', shopPort], storefrontDirectory);
  start('Admin', vite, ['--host', '127.0.0.1', '--port', adminPort, '--strictPort'], adminDirectory);
  const readiness = await Promise.all([waitUntilReady(shop + '/robots.txt'), waitUntilReady(admin + '/')]);
  if (stopped) return;
  if (readiness.includes(false)) throw new Error('The storefront or staff workspace did not become ready.');
  const urls = 'Storefront ' + shop + '  |  Staff ' + admin;
  announce({ urls });
  console.log(urls);
}

try {
  await launch();
} catch (error) {
  console.error(error.message);
  stop(1, error.message);
}
