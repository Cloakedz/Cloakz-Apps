// The Cloakz Launcher: one window that installs, updates and starts the games (games.js) and keeps itself up to date (update.js).
const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require("electron");
const path = require("path"), { pathToFileURL } = require("url");

// everything lives in one folder: games, downloads and the window's own data (CLOAKZ_HOME is for testing)
const home = process.env.CLOAKZ_HOME || path.join(process.env.LOCALAPPDATA, "Cloakz", "Launcher");
app.setPath("userData", path.join(home, "window"));
app.setAppUserModelId("Cloakz.Launcher");

if (!app.requestSingleInstanceLock()) app.quit();
else start();

function start() {
  const self = require("./update")({ id: "launcher" });
  if (self.updating) return;
  const page = path.join(__dirname, "index.html");
  let win;
  const send = () => { if (win && !win.isDestroyed()) win.webContents.send("state", state()); };
  const games = require("./games")(home, send);
  const state = () => ({ ...games.state(), version: app.getVersion(), update: self.ready()?.version });

  const actions = {
    state: () => {},
    refresh: () => { games.refresh(true); self.check().then(send); },
    install: id => { games.install(id); },
    cancel: id => { games.cancel(id); },
    play: id => { games.play(id); },
    page: id => { const g = games.find(id); if (g) shell.openExternal(g.page); },
    uninstall: id => {
      const g = games.find(id);
      const answer = g && dialog.showMessageBoxSync(win, { type: "question", title: "Cloakz Launcher", message: `Uninstall ${g.name}?`, detail: "This deletes the game files the launcher installed. You can install it again any time.", buttons: ["Uninstall", "Cancel"], defaultId: 1, cancelId: 1, noLink: true });
      if (answer === 0) games.uninstall(id);
    },
    restart: () => { if (!games.busy() && self.install({ open: true })) app.quit(); },
  };
  ipcMain.handle("do", (event, action, id) => {
    if (event.senderFrame?.url !== pathToFileURL(page).href || !Object.hasOwn(actions, action)) throw Error("Not allowed");
    actions[action](String(id ?? ""));
    return state();
  });

  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    win = new BrowserWindow({
      width: 1160, height: 740, minWidth: 820, minHeight: 560, show: false, backgroundColor: "#0b0407", title: "Cloakz Launcher", icon: path.join(__dirname, "icon.png"),
      titleBarStyle: "hidden", titleBarOverlay: { color: "#00000000", symbolColor: "#eef0f4", height: 52 },
      webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", e => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_w, _p, reply) => reply(false));
    win.once("ready-to-show", () => win.show());
    win.on("close", e => {
      if (games.busy() && dialog.showMessageBoxSync(win, { type: "question", title: "Cloakz Launcher", message: "A game is still installing.", detail: "Closing the launcher stops it. You can start it again later.", buttons: ["Keep installing", "Close anyway"], defaultId: 0, cancelId: 0, noLink: true }) === 0) e.preventDefault();
    });
    win.loadFile(page);
    games.refresh();
    setInterval(() => { games.refresh(); send(); }, 15 * 60e3);   // new games and new versions show up while it's open
    setInterval(() => { if (self.ready() && !start.told) { start.told = true; send(); } }, 5000);   // the launcher's own update finished downloading
  });
}
