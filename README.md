# ptzIP

This project was built with [Lovable](https://lovable.dev).

## Live Discovery

ptzIP starts with an empty device list in Live Discovery. No network requests are sent until you pair the local companion and choose a scan or manual IP query. Demo Sandbox is an explicit, separate sample-data workspace; its actions never configure physical devices.

1. Download `ptzip-helper.cjs` from the main screen.
2. Install Node.js 20+ and open a terminal in the download folder.
3. Run `node ptzip-helper.cjs https://YOUR-APP-ORIGIN` using the exact command shown by ptzIP.
4. Paste the terminal's pairing token into ptzIP and allow browser local-network access.
5. Click **Scan Network** to automatically scan connected private IPv4 interfaces. If you click before pairing, setup opens immediately and scanning starts when pairing succeeds. Leave the target blank for automatic selection, or enter a private IP, CIDR from /24 to /32, or full range such as `192.168.1.140 - 192.168.1.160`. Manual sweeps are limited to 256 addresses. Larger connected subnets are bounded to the interface's local /24 plus ONVIF announcements; use explicit ranges to check additional addresses. Use Manual IP to query an individual camera, such as `192.168.1.147`, with its web service port.

The companion binds to `127.0.0.1:3344`, verifies the pairing token in `X-Camera-Token`, and accepts only the exact ptzIP and RigRunner origins listed in the helper. It supports ONVIF discovery, HTTP camera identification, and TCP checks. It must run on the same computer as the browser and have access to the camera switch or routed VLAN. An open service without identifiable camera branding is not listed as a camera. Unknown MAC, serial and firmware values remain “Not reported”. Discovery is read-only. The one action that changes a camera is the Panasonic address change (IP address, subnet mask, gateway, DNS and HTTP port), sent only after you confirm it in the inspector; other brands are changed in their own web pages. Cinema camera addresses must be set on the camera or via DHCP.

## Install ptzIP

Open the published app in Chrome or Edge and select **Install app**, or use Safari's **Add to Dock**. ptzIP opens in its own window with an app icon. Internet access is required; no offline service worker is installed. Previously installed copies may need removing and reinstalling for the updated ptzIP name to appear.

## Camera patch sheets

Export the current filtered view as `ptzIP-camera-patch-sheet.csv`, or choose **Print / Save PDF** and select **Save as PDF** in the print dialog. Demo exports are labelled simulated in the printable sheet.

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Desktop app (.dmg / .exe)

Crew can click **Get desktop app** to install ptzIP with built-in network scanning and no terminal setup. Installers are built by `.github/workflows/desktop-release.yml`: push a tag like `v1.0.0` from your connected GitHub repo, then set `VITE_DESKTOP_RELEASES_URL` to `https://github.com/OWNER/REPO/releases/latest/download` so the download buttons point at the release. Builds are unsigned unless you add Apple/Windows signing certificates.

### Connection and installer checks

The desktop workspace shows actual private IPv4 interface names, addresses and prefixes from the paired companion. Connections refresh every 15 seconds while idle and can be refreshed manually. Scans still search automatically; a local /24 sweep limit is not the full interface prefix. A camera outside all reported interface ranges is highlighted separately from an unanswered web port.

The installed native version comes from Electron, not the website version. The app checks the fixed public GitHub latest-release endpoint on opening and on request (native checks cached for one minute). It offers only the matching Mac or Windows asset from this repository, never installs automatically, and sends no camera or credential data. Offline or incomplete-release checks report an error rather than claiming the app is current. Older installers need one manual reinstall to gain this capability.

Run a new Desktop release workflow to publish the package.json version; manual runs use that version so future native changes must bump it. Publish the website changes separately.

### RigRunner hardware bridge

The desktop app shows **Pair with RigRunner** with a copyable token. Electron keeps this token in the app's private user-data folder so it survives restarts; a separately run terminal helper still creates a new token each time unless `PTZIP_TOKEN` is supplied. RigRunner uses the same `127.0.0.1:3344` companion and token for scanning, Panasonic preset recall (`POST /ptz`) and ATEM program/preview/cut/auto control (`POST /atem`). PTZ presets are limited to 1–100 and use the Panasonic AW CGI command with a three-second timeout. ATEM control uses the bundled `atem-connection` library, one persistent connection per switcher IP and automatic reconnection; no extra installation is needed in the packaged app. `/health` advertises `ptz-recall` and `atem` alongside `panasonic-network`.

RigRunner control is optional; ptzIP never depends on it. Every route needs the pairing token and a private IPv4 device address, and replies `{ ok: true }` or `{ ok: false, error }`.

- `POST /ptz` (Panasonic AW): `{ ip, preset }` recall, `{ op: "store", preset }`, `{ op: "move", pan, tilt }` and `{ op: "zoom", pos }` (speeds −49 to +49, 0 stops).
- `POST /atem`: `program`, `preview`, `cut`, `auto`, `usk`, `style`, `next`, `dsk`, `dskTie`, `ftb`, `aux`, `supersource` (layouts `side-by-side`, `quad`, `pip`, or none to keep the desk's box positions), `mediaPlayer`, `audio` (gain in dB), `stream`, `record`.
- `GET /capabilities` lists the ops per protocol and the helper version; `GET /atem/state?ip=` returns each M/E's program and preview, keys on air, fade to black, and stream/record state.

### Remaining verification and signing

Camera Support lists implemented discovery methods, not certified models. Confirm each crew model with physical tests: Ethernet alone, Ethernet plus Wi-Fi, same range, Panasonic/Sony different range on the same switch, and password-protected browser controls. Save a scan report per case. No model is marked verified without this evidence.

Camera passwords are entered only into the camera's own page in the system browser. ptzIP does not collect or store them, and they do not belong in reports or exports. Automatic tally commands remain unavailable until a read-only-discovery-independent vendor adapter is safely tested, including guaranteed tally reset.

Installers remain unsigned. Signing needs the owner's Apple Developer account (Developer ID Application certificate and notarization credentials) and a Windows code-signing certificate or trusted signing service. Do not place certificates, passwords or keys in source. Configure them as GitHub Actions secrets when available; remove CSC_IDENTITY_AUTO_DISCOVERY=false only when Mac signing and notarization are configured and verify the resulting installers on real Mac/Windows machines before calling them signed.

### v1.5.0 additions

- **Works without internet.** Installers carry their own copy of the app screens (`build/app`, made in CI by `electron/prepare-app.mjs`) and open it from `127.0.0.1`; the published site is only a fallback.
- **Updates.** *Download and open* saves the newer installer to Downloads, checks it against GitHub's published SHA-256 and opens it. Nothing installs by itself.
- **Signing (optional).** Add repository secrets `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`; without them installers are unsigned.
- **Camera tools** (`POST /camera/identify`, `/camera/snapshot`, `/camera/ccu`, `/camera/streams`): tally identify (never touches a lit tally), still picture, Panasonic white balance / iris / gain, stream-port check.
- **RigRunner.** `POST /ptz` accepts `protocol: "visca"` for VISCA-over-IP cameras (same ops). Several ATEMs can be open at once; `GET /atem/connections` lists them. Live desk state: open `ws://127.0.0.1:3344/ws?token=<pairing token>` and send `{"watch":{"atem":["<ip>"]}}`; each change arrives as `{"type":"atem","ip","connected","state"}`.
