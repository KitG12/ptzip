// Run after `vite build` (GitHub Actions does this): writes build/app, the copy of the app screens
// that ships inside the installer so ptzIP opens on networks with no internet.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SITE = 'https://ptzip.lovable.app';
const out = path.resolve('build/app');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('dist/client', out, { recursive: true });
for (const extra of ['downloads', '_headers']) fs.rmSync(path.join(out, extra), { recursive: true, force: true });

const worker = (await import(pathToFileURL(path.resolve('dist/server/index.mjs')).href)).default;
const page = await worker.fetch(new Request('http://127.0.0.1:3343/'), {}, { waitUntil() {}, passThroughOnException() {} });
if (!page.ok) throw Error(`The app page could not be rendered (HTTP ${page.status}).`);
const html = await page.text();

// Images hosted beside the published site (the company logo) are copied in as well.
const hosted = new Set([...html.matchAll(/\/__l5e\/assets-v1\/[\w-]+\/[\w.-]+/g)].map(match => match[0]));
for (const file of fs.readdirSync('src/assets').filter(name => name.endsWith('.asset.json'))) {
  const { url } = JSON.parse(fs.readFileSync(path.join('src/assets', file), 'utf8'));
  if (/^\/__l5e\/assets-v1\/[\w-]+\/[\w.-]+$/.test(url)) hosted.add(url);
}
for (const url of hosted) {
  const response = await fetch(SITE + url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error(`Could not copy ${url} (HTTP ${response.status}).`);
  const target = path.join(out, url);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(await response.arrayBuffer()));
}
// index.html is written last: the desktop app only uses this folder when it is present.
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(`Offline copy ready: ${out} (${hosted.size} hosted images).`);
