const { contextBridge, ipcRenderer, webUtils } = require("electron");
const call = async (ch, a) => { const r = await ipcRenderer.invoke(ch, a); if (r && r.error) throw new Error(r.error); return r && r.ok; };
const api = { onState: fn => ipcRenderer.on("state", (_e, s) => fn(s)), dropped: f => call("look", webUtils.getPathForFile(f)) };
for (const ch of ["state", "check", "get", "play", "add", "publish", "self", "set", "pick", "folder", "entry", "cover", "remove"]) api[ch] = a => call(ch, a);
contextBridge.exposeInMainWorld("rc", api);
