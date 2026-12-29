const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, shell } = require("electron");

const DIST_DIR = path.join(__dirname, "..", "dist");
const PREFERRED_PORT = 4179;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const safeRel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      let filePath = path.join(DIST_DIR, safeRel);
      if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", () => {
      server.listen(0, "127.0.0.1", () => resolve(server));
    });
    server.listen(PREFERRED_PORT, "127.0.0.1", () => resolve(server));
  });
}

let serverRef = null;

async function createWindow() {
  serverRef = await startStaticServer();
  const port = serverRef.address().port;
  const iconPath = path.join(DIST_DIR, "app-icon.png");
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 620,
    title: "Folio - Sales Manager",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: "#f5f5f7",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://accounts.google.com/")) {
      return { action: "allow" };
    }
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  await win.loadURL(`http://127.0.0.1:${port}/`);
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (serverRef) serverRef.close();
  if (process.platform !== "darwin") app.quit();
});
