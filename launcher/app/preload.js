const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("launcher", {
  act: (action, id) => ipcRenderer.invoke("do", action, id),
  watch: seen => ipcRenderer.on("state", (_e, state) => seen(state)),
});
