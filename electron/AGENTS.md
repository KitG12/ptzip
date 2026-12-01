# electron/

- Offline first: the shell serves build/app (prerendered in CI by prepare-app.mjs after `vite build`) read-only on 127.0.0.1 through app-server.cjs, and loads the published site only when that copy is missing or fails to load. The helper is given that local origin so it trusts it. Why: crews run ptzIP on camera networks with no internet.
- app-server.cjs must stay free of Electron imports so tests can run it in Node.
- Updates never install themselves: on the user's click the installer is saved to Downloads, checked against GitHub's published SHA-256 when present, then opened. Only ptzIP release URLs are downloaded.
- IPC calls accept only the app's own main window (bundled origin or published origin).
- Signing is optional and driven only by repository secrets in the release workflow; with none set the build stays unsigned.
