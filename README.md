# DoomsdaySpoilerShield

**DoomsdaySpoilerShield** is a desktop overlay and browser extension combo designed to protect you from *Avengers: Doomsday* spoilers—and double as a distraction blocker while you work.

## How It Works

- **Anti-Spoiler Countdown Mode (Default):** Displays a floating HUD with a live countdown to the *Avengers: Doomsday* release (`2026-12-17 00:00:00`). Once the release date arrives, any tab navigating to blocked social media sites is automatically closed with a Doctor Doom blast animation targeting the tab.
- **Focus / Traditional Mode (Always-On Blocker):** From the system tray icon, you can enable **Traditional Mode** (*Modo tradicional (Sin contador)*) at any time. This hides the countdown HUD and immediately blocks social media tabs even before the release date, turning the app into a lightweight social media blocker to help you stay focused while working.

### Blocked Domains

By default, the extension monitors and blocks:
- `youtube.com`
- `instagram.com`
- `x.com`
- `twitter.com`
- `tiktok.com`

## Architecture

- **`DoomsdayOverlay.exe` (`overlay-app/`):** Transparent, click-through, always-on-top Electron overlay spanning all connected displays. It runs a local HTTP server on `127.0.0.1:8765` to receive tab coordinates and trigger the blast animation, plus a system tray menu to switch modes or exit.
- **`extension/`:** Manifest V3 browser extension (`manifest.json` and `background.js`) that detects navigation to blocked domains, reads the active window/tab geometry, and asks the overlay to block the tab.

## Setup & Usage

1. **Start the Overlay:**
   - Run `DoomsdayOverlay.exe` from the root directory.
   - *(Optional, for development)* Inside `overlay-app/`, run `npm install` and then `npm start` (or `npm run build` to rebuild `DoomsdayOverlay.exe`).
2. **Load the Browser Extension:**
   - Open your Chromium-based browser's extensions page (e.g., `chrome://extensions` or `opera://extensions`).
   - Enable **Developer mode**.
   - Click **Load unpacked** and select the `extension/` folder.
3. **Controls:**
   - **Tray Icon:** Right-click the green tray icon to toggle **Modo tradicional (Sin contador)** or exit the app.
   - **Keyboard Shortcut:** Press `Ctrl+Shift+Q` to quit the overlay at any time.
