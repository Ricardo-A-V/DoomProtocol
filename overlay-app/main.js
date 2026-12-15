const { app, BrowserWindow, screen, Tray, Menu, nativeImage, globalShortcut } = require("electron");
const http = require("http");
const zlib = require("zlib");

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const GX_SIDEBAR_WIDTH = 42;
const GX_CORNER_WIDTH = 40;
const PINNED_TAB_WIDTH = 40;
const MAX_TAB_WIDTH = 200;

let traditionalMode = false;
let tray = null;
let virtualBounds = { minX: 0, minY: 0, maxX: 1920, maxY: 1080 };

function createTrayIcon() {
  const width = 16;
  const height = 16;
  const rawData = Buffer.alloc((width * 4 + 1) * height);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    rawData[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const isBorder = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      rawData[px] = isBorder ? 20 : 46;
      rawData[px + 1] = isBorder ? 90 : 204;
      rawData[px + 2] = isBorder ? 50 : 113;
      rawData[px + 3] = 255;
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c;
  }

  function makeChunk(type, data) {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);

    const crcInput = Buffer.concat([typeBuf, data]);
    let crc = 0xffffffff;
    for (let i = 0; i < crcInput.length; i++) {
      crc = crcTable[(crc ^ crcInput[i]) & 0xff] ^ (crc >>> 8);
    }
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);

    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const idat = zlib.deflateSync(rawData);
  const pngBuffer = Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0))
  ]);

  return nativeImage.createFromBuffer(pngBuffer);
}

// Compute the bounding box across all connected displays and anchor the HUD to the leftmost screen
function syncMultiMonitorLayout(overlayWindow) {
  const displays = screen.getAllDisplays();
  const minX = Math.min(...displays.map((d) => d.bounds.x));
  const minY = Math.min(...displays.map((d) => d.bounds.y));
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width));
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height));

  virtualBounds = { minX, minY, maxX, maxY };

  // Explicitly call setBounds after window creation so Windows does not clamp negative monitor coordinates
  overlayWindow.setBounds({
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY
  });

  // Pick the leftmost display (lowest X, then lowest bottom edge) so the HUD never falls into dead space
  const leftmostDisplay = [...displays].sort((a, b) => {
    if (a.bounds.x !== b.bounds.x) return a.bounds.x - b.bounds.x;
    return (b.bounds.y + b.bounds.height) - (a.bounds.y + a.bounds.height);
  })[0];

  const hudLeft = (leftmostDisplay.workArea.x - minX) + 28;
  const hudBottom = (maxY - (leftmostDisplay.workArea.y + leftmostDisplay.workArea.height)) + 24;

  overlayWindow.webContents.send("update-hud-position", { hudLeft, hudBottom });
}

function startOverlayServer(overlayWindow) {
  const server = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/blast") {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        try {
          const {
            visualIndex,
            pinnedCount,
            normalTabsCount,
            isBeforeRelease,
            winLeft,
            winTop,
            winWidth,
            winState
          } = JSON.parse(body);

          if (isBeforeRelease && !traditionalMode) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ blocked: false }));
            return;
          }

          // Windows pads maximized windows with an invisible 8px outer resize frame
          const borderOffset = winState === "maximized" ? 8 : 0;
          const actualWinLeft = winLeft + borderOffset;
          const actualWinTop = winTop + borderOffset;
          const actualWinWidth = winWidth - (borderOffset * 2);

          const leftOffset = GX_SIDEBAR_WIDTH + GX_CORNER_WIDTH + (pinnedCount * PINNED_TAB_WIDTH);
          const availableTabBarWidth = actualWinWidth - leftOffset - 160;
          const currentTabWidth = Math.min(MAX_TAB_WIDTH, availableTabBarWidth / Math.max(1, normalTabsCount));

          const globalTargetX = actualWinLeft + leftOffset + (visualIndex * currentTabWidth) + (currentTabWidth / 2);
          const globalTargetY = actualWinTop + 18;

          // Translate global virtual-desktop coordinates into local overlay canvas coordinates
          const targetX = Math.round(globalTargetX - virtualBounds.minX);
          const targetY = Math.round(globalTargetY - virtualBounds.minY);

          overlayWindow.webContents.send("trigger-doom-blast", { targetX, targetY });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ blocked: true }));
        } catch (err) {
          res.writeHead(400);
          res.end("Invalid payload");
        }
      });
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  server.listen(8765, "127.0.0.1");
}

app.whenReady().then(() => {
  const overlayWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    x: 0,
    y: 0,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  overlayWindow.setIgnoreMouseEvents(true);
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.loadFile("overlay.html");

  overlayWindow.webContents.on("did-finish-load", () => {
    syncMultiMonitorLayout(overlayWindow);
  });

  // Automatically readjust overlay bounds if a monitor is plugged, unplugged, or rearranged
  screen.on("display-added", () => syncMultiMonitorLayout(overlayWindow));
  screen.on("display-removed", () => syncMultiMonitorLayout(overlayWindow));
  screen.on("display-metrics-changed", () => syncMultiMonitorLayout(overlayWindow));

  tray = new Tray(createTrayIcon());
  tray.setToolTip("Doomsday Spoiler Shield");

  function updateTrayMenu() {
    const contextMenu = Menu.buildFromTemplate([
      {
        label: traditionalMode ? "Estado: Solo Doom (Bloqueo activo)" : "Estado: Cuenta atrás Doomsday",
        enabled: false
      },
      {
        label: "Modo tradicional (Sin contador)",
        type: "checkbox",
        checked: traditionalMode,
        click: (menuItem) => {
          traditionalMode = menuItem.checked;
          overlayWindow.webContents.send("set-traditional-mode", traditionalMode);
          updateTrayMenu();
        }
      },
      { type: "separator" },
      { label: "Salir (Ctrl+Shift+Q)", click: () => app.quit() }
    ]);
    tray.setContextMenu(contextMenu);
  }

  updateTrayMenu();
  globalShortcut.register("CommandOrControl+Shift+Q", () => app.quit());

  startOverlayServer(overlayWindow);
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});