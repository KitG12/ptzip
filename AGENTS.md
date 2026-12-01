<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## ptzIP architecture
- Keep network validation in a browser-safe shared module so simulated PTZ changes are tested.
- Real LAN discovery uses the downloadable origin-and-token-restricted loopback companion because the hosted app cannot access workstation UDP networks.
- Keep the old helper download URL compatible with the branded helper; both copies must implement the same validated bounded scan targets.
- Automatic scans enumerate private IPv4 interfaces in the local companion, with local /24 bounds on large networks; browsers must never fabricate connected interfaces or bypass pairing.
- Discovery stays read-only. Camera address writes remain limited to the user-confirmed Panasonic address change (validated private unicast target, camera re-found by MAC first). Separate RigRunner routes may recall validated Panasonic presets and control ATEM switchers; never imply a simulated action modifies physical devices.
- Panasonic support reimplements the EasyIP UDP exchange from documented facts only: discovery request/announcement (10670→10669) and the address change (request type 2 → camera ack type 3 → confirm type 4 → announcement), echoing fields ptzIP does not understand from the camera's own announcement; tests pin the bytes to recorded packets. When no acknowledgement arrives, re-read the camera's announcement and report whether it kept or changed its settings, with details for support, rather than guessing.
- UDP vendor searches send from a socket bound to each adapter address, and on macOS the desktop app also uses a bundled C sender (electron/native, IP_BOUND_IF, built in CI) because macOS routes 255.255.255.255 only via the default route; scans return per-method diagnostics.
- Camera records are session-only unless the user saves a rig; saved rigs stay on the computer (a file via the desktop bridge, browser storage otherwise), never in the cloud, because ptzIP must work with no internet or account.
- Desktop installation uses manifest-only PWA support with bundled icons; do not add an app-shell service worker unless offline use is requested, to avoid stale preview caches.
- The web page is only a download page; the scanner UI renders solely inside the Electron shell (detected via the preload bridge), and the Demo Sandbox is not shown.
- The Electron shell opens its bundled offline copy of the screens and falls back to the published site (details: electron/AGENTS.md). It forks the helper with a persistent token exposed via preload; installers are built only in GitHub Actions, never in the Lovable build.
- RigRunner shares the desktop helper on 127.0.0.1:3344 through a fixed ptzIP/RigRunner origin allowlist and X-Camera-Token. Bundle atem-connection into the installer helper; keep one reconnecting ATEM instance per IP and do not alter discovery or Panasonic address-edit routes when changing show control.
- RigRunner control (POST /ptz, POST /atem, GET /capabilities, GET /atem/state) always needs the token and a private IPv4 target, replies { ok } or { ok: false, error }, and checks the switcher's reported state before sending so missing features answer "unsupported on this model". HELPER_VERSION in the helper must equal the package version (a test pins it).
- Installer packaging never ships or rebuilds node_modules (npmRebuild off, node_modules excluded): the helper is pre-bundled, and native add-on compiles break CI.
- Native release checks use a main-frame, origin-restricted IPC call to a fixed GitHub endpoint and validated platform assets; no camera or credential data is sent, and updates never install themselves (electron/AGENTS.md).
- Read connected interface addresses from authenticated companion health responses, refresh while idle, and preserve multiple adapters sharing a subnet so crew can see actual connections.
- Address-range badges compare camera addresses with actual interface prefixes, not bounded sweep prefixes; an unanswered web port alone is not evidence of a different subnet.
- Desktop releases use the package version for manual release tags; bump it when native scanner or shell code changes so update checks can distinguish installers.
- The companion records every refused request, including wrong or missing tokens but never the token itself (reason, origin, host; clipped, last five, repeats merged) and returns them only in the authenticated /health reply, so 403s can be diagnosed without exposing them to untrusted sites.
- Inspector camera tools use token-protected helper routes on one private address: identify never touches a lit tally and always puts it out again; movement lasts only while a button is held; readdressing stays Panasonic-only and is never offered for cinema cameras.
- Report only what a camera said: stream addresses need an answering stream port, and an NDI name makes a camera row only for a known camera maker.
- /ws pushes desk state with the token in the query string, so refusal-log paths are stored without their query.
