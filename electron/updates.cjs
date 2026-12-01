// Native-only release check and installer download. No camera information or credentials leave the computer.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { finished } = require('node:stream/promises');
const { once } = require('node:events');
const RELEASE_API = 'https://api.github.com/repos/KitG12/ptzIP/releases/latest';
function parts(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : null;
}
function newer(latest, installed) {
  const a = parts(latest), b = parts(installed);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}
function releaseResult(data, installed, platform) {
  if (data.draft || data.prerelease || !parts(data.tag_name || '')) throw Error('No stable release available.');
  const file = platform === 'darwin' ? 'ptzIP-mac.dmg' : platform === 'win32' ? 'ptzIP-win.exe' : null;
  const expected = `https://github.com/KitG12/ptzIP/releases/download/${data.tag_name}/${file}`;
  const asset = Array.isArray(data.assets) ? data.assets.find(a => a.name === file && a.browser_download_url === expected) : null;
  const available = newer(data.tag_name, installed);
  if (available && !asset) throw Error('The latest installer is not ready for this computer.');
  // GitHub publishes a SHA-256 for each installer; when present, the download is checked against it.
  const digest = asset && /^sha256:[0-9a-f]{64}$/.test(asset.digest || '') ? asset.digest.slice(7) : '';
  return { installed, latest: data.tag_name.replace(/^v/, ''), available, url: asset ? expected : '', digest, checkedAt: new Date().toISOString() };
}
async function checkRelease(installed, platform, fetcher = fetch) {
  const response = await fetcher(RELEASE_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!response.ok) throw Error('Could not check updates. Try again when connected to the internet.');
  return releaseResult(await response.json(), installed, platform);
}
const INSTALLER_URL = /^https:\/\/github\.com\/KitG12\/ptzIP\/releases\/download\/v\d+\.\d+\.\d+\/ptzIP-(mac\.dmg|win\.exe)$/;
const MAX_INSTALLER = 600 * 1024 * 1024;
// Saves the newer installer the last check found into `folder`. The user starts this and runs the installer themselves.
async function downloadInstaller(update, folder, { fetcher = fetch, onProgress = () => {} } = {}) {
  const match = INSTALLER_URL.exec((update && update.url) || '');
  if (!match || !update.available || !parts(update.latest || '')) throw Error('No newer installer is available.');
  let response;
  try { response = await fetcher(update.url, { signal: AbortSignal.timeout(20 * 60 * 1000) }); }
  catch { throw Error('Could not download the installer. Check your internet connection and try again.'); }
  if (!response.ok || !response.body) throw Error('Could not download the installer. Check your internet connection and try again.');
  const from = new URL(response.url || update.url);
  if (from.protocol !== 'https:' || !/(^|\.)(github\.com|githubusercontent\.com)$/.test(from.hostname)) throw Error('The installer came from an unexpected address, so it was not saved.');
  const total = Number(response.headers.get('content-length')) || 0;
  if (total > MAX_INSTALLER) throw Error('The installer is larger than expected, so it was not saved.');
  const file = path.join(folder, `ptzIP-${update.latest}-${match[1]}`), partial = `${file}.download`;
  const hash = crypto.createHash('sha256'), out = fs.createWriteStream(partial);
  let received = 0;
  try {
    for await (const chunk of response.body) {
      received += chunk.length;
      if (received > MAX_INSTALLER) throw Error('The installer is larger than expected, so it was not saved.');
      hash.update(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
      onProgress(total ? Math.min(1, received / total) : 0);
    }
    out.end();
    await finished(out);
    if (update.digest && hash.digest('hex') !== update.digest) throw Error('The downloaded installer did not match the published one, so it was deleted. Try again.');
    fs.renameSync(partial, file);
    return { file, verified: !!update.digest };
  } catch (error) {
    out.destroy();
    fs.rmSync(partial, { force: true });
    throw error;
  }
}
module.exports = { newer, releaseResult, checkRelease, downloadInstaller };