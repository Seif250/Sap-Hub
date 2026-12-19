# SAP Student Hub (Sales Assistant)

Fast, zero-admin web app for looking up British Council students, calculating pricing, tracking academic progression, and booking classes live from SAP.

## Quick Start (Zero Admin)
- **Run silently & open browser:** Double-click `sap-hub-server.exe` (opens `http://localhost:8787` with no black window).
- **Stop background server:** Double-click `scripts/stop-sap-hub.bat`.
- **Auto-start with Windows (Startup Apps):** Double-click `scripts/enable-startup.bat` (undo with `scripts/disable-startup.bat`).
- **Share to another PC:** Double-click `scripts/export-portable.bat` → creates `dist/SAP-Hub-Portable.zip` (clean, no personal cookies or logs).

## Browser Extension Setup
1. Open `edge://extensions` (or `chrome://extensions`) and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. The extension auto-syncs SAP cookies and bridges requests directly from your browser.

## Project Structure
| Path | Purpose |
|---|---|
| `sap-hub-server.exe` | Standalone Rust HTTP + SAP proxy server (silent background mode) |
| `index.html` | Main web app entry point |
| `src/ui/` | UI components (`app.js`, `app-screens.js`, `booking-modal.js`, `ui-kit.js`, `icons.js`) |
| `src/sap/` | SAP Web Dynpro & Registration clients/services |
| `src/kb/` | Knowledge base: pricing, levels, and academic progression rules (`bc-kb.js`) |
| `src/styles/` | Custom app stylesheet (`styles.css`) |
| `src/vendor/` | Local bundled assets (Tailwind CSS v3, React 18, HTM) |
| `extension/` | Chrome/Edge MV3 Auto-Sync & Direct Bridge extension |
| `server/rust/` | Rust source code for `sap-hub-server.exe` |
| `server/server.ps1` | PowerShell fallback server |
| `server/runtime/` | Local runtime state (`active_cookie.txt`, `traffic_logs/`) — gitignored |
| `scripts/` | Helper batch & PowerShell scripts (start, stop, startup, export, build) |
| `tests/` | Automated test suite (`tests.html`, `test-suite.js`, `run-tests.ps1`) |
| `functions/` | Cloudflare Pages Functions (`/api/*`) |
| `dist/` | Exported portable ZIP packages (`SAP-Hub-Portable.zip`) — gitignored |

## Rebuild Rust Server (Optional)
Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-rust-server.ps1`
