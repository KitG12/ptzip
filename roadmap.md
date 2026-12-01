# ptzIP

## Crew improvements
- [x] 2. Show actual connected interfaces before/during scans and highlight different address ranges.
- [x] 3. Show installed version, check releases and offer the correct installer.
- [x] Publish website — live at https://ptzip.lovable.app with the copyright credit and logo; download links serve the v1.1.0 installers.
- [x] v1.1.0 Desktop release — published on GitHub (run 4, commit c945cdd); Mac and Windows installers now serve from releases/latest.
- [ ] 1. Verified model support — blocked on model details and physical camera tests.
- [x] 4. Tally identification — built in v1.5.0 for Panasonic and Sony (never touches a lit tally); confirm on physical cameras.
- [x] 5. Password-protected controls — retain camera-owned browser login without collecting or exporting credentials; physical camera login verification is pending.
- [ ] 6. Signed installers — blocked on Apple Developer and Windows signing certificates.

- [x] Sweep all discovery entry points, setup cancellation, scan results and network summaries.
- [x] Make Scan Network select connected interfaces automatically, prompt pairing visibly, and resume after pairing.
- [x] Test automatic interface targeting and paired scanning with real local responses.
- [x] Rename all app branding, installation metadata, exports and documentation to ptzIP.
- [x] Default to empty Live Discovery and explicit Demo Sandbox selection.
- [x] Show inline companion setup, command copy and connection status.
- [x] Validate and execute entered IP, CIDR and bounded IP ranges.
- [x] Verify live-first and paired manual/sweep flows.
- [x] Add and verify manifest-only desktop installation and branded icons.
- [x] Build the two-pane camera finder and adaptive inspectors.
- [x] Complete simulated scanning, filtering, manual add, PTZ validation and confirmation.
- [x] Connect a downloadable local discovery helper and web remote launcher.
- [x] Add CSV and printable patch sheets.
- [x] Test camera rules and desktop/tablet/phone flows.

## External limits

- Physical camera verification requires cameras on the user’s LAN. Companion pairing, HTTP identification, TCP check, remote launch and read-only safeguards were verified against a local test camera endpoint.
- Address changes work for Panasonic cameras only (EasyIP exchange, tested against recorded packets and a stand-in camera, not yet on physical cameras); other brands remain read-only.
- [x] Manual IP query shows reachable unidentified devices
- [x] Sony, Blackmagic (Bonjour) and Canon (XC web info) discovery
- [x] Show Single Cell Films LTD name and the supplied company logo in the copyright and ownership credit.
- [x] Add a zero-camera diagnosis with searched connections, method results, next steps and a complete report.
- [x] Rebrand the icon: no perforation marks, bigger lens and target, blue PTZ lens in the centre; rebuilt every icon size, favicon and installer icon.
- [x] Change a Panasonic camera's IP address, mask, gateway, DNS and port from the inspector (v1.2.0).
- [x] Trust only the three supplied RigRunner origins alongside ptzIP; keep 127.0.0.1:3344, pairing-token checks, and accept X-Camera-Token.
- [x] Add validated Panasonic preset recall (POST /ptz) and persistent reconnecting ATEM control (POST /atem) without changing scanning or address editing.
- [x] Bundle atem-connection into the desktop helper; expose ptz-recall and atem in /health.
- [x] Add a Pair with RigRunner panel with a persistent token, working Copy button, and restart behaviour.
- [x] Test bridge rules, bundled PTZ/ATEM behaviour, existing scanning/address editing, and the pairing panel.
- [x] Publish the v1.3.0 website and build new Mac and Windows installers.
- [x] v1.3.0 Desktop release — published on GitHub (run 10, commit 161ebd8); Mac and Windows installers with the RigRunner bridge serve from releases/latest.
- [x] Address change tells the crew whether the camera kept or changed its settings when it does not confirm, and logs details for support (v1.3.1).
- [ ] Confirm a Panasonic address change on a physical AW-UE100 — waiting on a try within 20 minutes of camera power-on with the v1.3.1 installer.
- [x] Companion logs each refused request (origin and host received) and the Pair with RigRunner panel shows the most recent ones; a taken port 3344 is reported at startup (v1.3.2).
- [ ] RigRunner 403 on Mac/Brave — the v1.3.0 installer's helper does trust RigRunner; cause to be read from the refusal panel in v1.3.2.
- [x] Full RigRunner control in the helper (v1.4.0): Panasonic move, zoom and preset store; ATEM keys, transition style and selection, DSK, fade to black, aux, SuperSource, media player, audio, stream and record; GET /capabilities and GET /atem/state. Tested against stand-ins only.
- [x] v1.4.0 installers — superseded by v1.5.0.
- [ ] Confirm the new camera and switcher commands on physical Panasonic cameras and a physical ATEM.

## v1.5.0 improvement list
- [x] Packaging: the desktop app carries its own screens and opens with no internet; one-click "Download and open" updates checked against the published checksum; release workflow signs and notarises when certificates are added as repository secrets.
- [x] Inspection: tally identify, still picture, hold-to-move test pad, Panasonic white balance / iris / gain.
- [x] Discovery: "Move to my network" for Panasonic cameras on another range, live monitoring every ten seconds, NDI names and stream-port check.
- [x] Workflow: saved rigs (save, load, delete, export and import a file), switcher input and notes per camera, real PDF patch sheet, one preset on every controllable camera.
- [x] RigRunner bridge: VISCA over IP on /ptz, several ATEMs at once with GET /atem/connections, live desk state pushed on /ws.
- [ ] v1.5.0 installers — building on GitHub from the "(v1.5.0)" commit; check the run succeeded and the offline-copy step passed.
- [ ] Signed installers — the user has no Apple Developer ID or Windows certificate yet; add them as repository secrets (names are in the release workflow) when bought.
- [ ] Change addresses on Sony and Canon cameras — not built: needs a physical camera (or a recorded exchange) to confirm the setup packet before ptzIP writes to one.
- [ ] Shutter control and pushing camera positions to RigRunner — not built: commands differ per model and need cameras to confirm.
- [ ] Confirm v1.5.0 camera tools, NDI and VISCA on physical cameras; update RigRunner to use /ws and protocol "visca".
