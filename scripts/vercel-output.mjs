import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const value = process.env.PSWISS_BACKEND_ORIGIN?.trim();
if (!value) throw new Error('Set PSWISS_BACKEND_ORIGIN to the HTTPS origin of the persistent backend.');
const backend = new URL(value);
if (backend.protocol !== 'https:' || backend.username || backend.password || backend.host === process.env.VERCEL_URL || backend.pathname !== '/' || backend.search || backend.hash) {
  throw new Error('PSWISS_BACKEND_ORIGIN must be a separate HTTPS origin, without a path or credentials.');
}
const access = process.env.PSWISS_SITE_ACCESS || 'private';
if (!['public', 'private'].includes(access)) throw new Error('PSWISS_SITE_ACCESS must be public or private.');
const output = path.join(root, '.vercel', 'output');
const assets = path.join(output, 'static');
const dist = path.join(root, 'dist');
await rm(output, { force: true, recursive: true });
await mkdir(assets, { recursive: true });

const routes = [{
  src: '/(.*)',
  headers: {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  },
  continue: true
}];
const proxy = (src, suffix) => ({
  src, dest: backend.origin + suffix,
  headers: { 'Cache-Control': 'private, no-store' }
});
if (access === 'private') {
  // The origin checks the preview cookie for every page, asset and API response.
  routes.push(proxy('/(.*)', '/$1'));
} else {
  for (const folder of ['assets', 'store', 'brand-assets']) {
    await cp(path.join(dist, folder), path.join(assets, folder), { recursive: true });
  }
  // Product data always comes from the current database, including a site's first visit.
  await rm(path.join(assets, 'store', 'products.js'));
  await cp(path.join(dist, 'index.html'), path.join(assets, 'maison.html'));
  await cp(path.join(dist, 'store', 'index.html'), path.join(assets, 'index.html'));
  routes.push(
    proxy('/api/(.*)', '/api/$1'),
    proxy('/store/products\\.js', '/store/products.js'),
    proxy('/brand-assets/(product-[a-f0-9-]+\\.(?:png|jpg|webp))', '/brand-assets/$1'),
    proxy('/preview-login', '/preview-login'),
    { src: '/(admin|private|exchange|partners)/?', dest: '/maison.html' },
    { src: '/', dest: '/index.html' },
    { handle: 'filesystem' },
    { src: '/.*', status: 404 }
  );
}
await writeFile(path.join(output, 'config.json'), JSON.stringify({version: 3, routes}, null, 2));
console.log('Vercel output created (' + access + ').');
