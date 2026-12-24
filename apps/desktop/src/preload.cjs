const { contextBridge, ipcRenderer } = require("electron");
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("splash", { problem: call("problem"), retry: call("retry"), openLibrary: call("open-library"), quit: call("quit") });
} else {
  contextBridge.exposeInMainWorld("openchalkDesktop", {
    ollama: {
      status: call("ollama:status"), start: call("ollama:start"), openDownloadPage: call("ollama:download-page"),
      pull: call("ollama:pull"), cancel: call("ollama:cancel"),
      onProgress: (fn) => { const f = (_e, p) => fn(p); ipcRenderer.on("ollama:progress", f); return () => ipcRenderer.off("ollama:progress", f); },
    },
    voice: {
      status: call("voice:status"), install: call("voice:install"), cancel: call("voice:cancel"),
      onProgress: (fn) => { const f = (_e, p) => fn(p); ipcRenderer.on("voice:progress", f); return () => ipcRenderer.off("voice:progress", f); },
    },
    checkForUpdate: call("update:check"),
    openReleases: call("update:open"),
    openLibrary: call("library:open"),
  });
}
