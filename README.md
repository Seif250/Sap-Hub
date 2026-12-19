# SAP Student Hub (Sales Assistant)

Fast, zero-admin web & desktop app for looking up British Council students, calculating pricing, tracking academic progression, and booking classes live from SAP.

## Quick Start (Zero Admin)
- **Desktop App (NO extension needed):** Double-click `sap-hub-app.exe` → sign in once on the `SAP Sign-In` tab → auto-syncs cookies (including `HttpOnly`) and runs Sales Assistant directly.
- **Browser + Silent Server:** Double-click `sap-hub-server.exe` (opens `http://localhost:8787` silently with no black window).
- **Load Extension Helper:** Double-click `scripts/install-extension.bat` (copies the `extension/` path to Clipboard and opens `edge://extensions`).
- **Stop background server:** Double-click `scripts/stop-sap-hub.bat`.
- **Auto-start with Windows (Startup Apps):** Double-click `scripts/enable-startup.bat` (undo with `scripts/disable-startup.bat`).
- **Share to another PC:** Double-click `scripts/export-portable.bat` → creates `dist/SAP-Hub-Portable.zip` (clean, no personal cookies or logs).

## Project Structure
| Path | Purpose |
|---|---|
| `sap-hub-app.exe` | Native Desktop App (WebView2) — replaces the browser extension completely |
| `sap-hub-server.exe` | Standalone Rust HTTP + SAP proxy server (silent background mode) |
| `index.html` | Main web app entry point |
| `src/ui/` | UI components (`app.js`, `app-screens.js`, `booking-modal.js`, `ui-kit.js`, `icons.js`) |
| `src/sap/` | SAP Web Dynpro & Registration clients/services |
| `src/kb/` | Knowledge base: pricing, levels, and academic progression rules (`bc-kb.js`) |
| `src/styles/` | Custom app stylesheet (`styles.css`) |
| `src/vendor/` | Local bundled assets (Tailwind CSS v3, React 18, HTM) |
| `extension/` | Optional Chrome/Edge MV3 Auto-Sync & Direct Bridge extension |
| `server/desktop/` | C# source for `sap-hub-app.exe` |
| `server/webview2/` | Official Microsoft Edge WebView2 loader DLLs |
| `server/rust/` | Rust source code for `sap-hub-server.exe` |
| `server/server.ps1` | PowerShell fallback server |
| `server/runtime/` | Local runtime state (`active_cookie.txt`, `traffic_logs/`, `webview2_profile/`) — gitignored |
| `scripts/` | Helper scripts (install-extension, start, stop, startup, export, build) |
| `tests/` | Automated test suite (`tests.html`, `test-suite.js`, `run-tests.ps1`) |
| `functions/` | Cloudflare Pages Functions (`/api/*`) |
| `dist/` | Exported portable ZIP packages (`SAP-Hub-Portable.zip`) — gitignored |

## Rebuild Binaries (Optional)
- Desktop App: `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-desktop-app.ps1`
- Rust Server: `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-rust-server.ps1`
