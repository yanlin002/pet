import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("desktopPet", {
  setClickThrough: (enabled: boolean) => ipcRenderer.invoke("window:set-click-through", enabled),
  getClickThrough: () => ipcRenderer.invoke("window:get-click-through"),
  setAlwaysOnTop: (enabled: boolean) => ipcRenderer.invoke("window:set-always-on-top", enabled),
  close: () => ipcRenderer.invoke("window:close"),
  setMode: (mode: string) => {
    ipcRenderer.send("pet:set-mode-fire", mode);
    return ipcRenderer.invoke("pet:set-mode", mode);
  },
  updateConfig: (config: Record<string, number>) => ipcRenderer.invoke("pet:update-config", config),
  updateConfigFire: (config: Record<string, number>) => ipcRenderer.send("pet:update-config-fire", config),
  setRenderOptions: (options: Record<string, boolean | number>) => ipcRenderer.invoke("pet:set-render-options", options),
  setRenderOptionsFire: (options: Record<string, boolean | number>) => ipcRenderer.send("pet:set-render-options-fire", options),
  notifyConfigApplied: (config: Record<string, number>) => ipcRenderer.send("pet:config-applied", config),
  notifyRenderOptionsApplied: (options: Record<string, boolean | number>) => ipcRenderer.send("pet:render-options-applied", options),
  onClickThroughChanged: (callback: (enabled: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, enabled: boolean) => callback(enabled);
    ipcRenderer.on("window:click-through-changed", listener);
    return () => ipcRenderer.off("window:click-through-changed", listener);
  },
  onCrawlTo: (callback: (point: { x: number; y: number }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, point: { x: number; y: number }) => callback(point);
    ipcRenderer.on("pet:set-target", listener);
    return () => ipcRenderer.off("pet:set-target", listener);
  },
  onTargetChanged: (callback: (point: { x: number; y: number; source?: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, point: { x: number; y: number; source?: string }) => callback(point);
    ipcRenderer.on("pet:set-target", listener);
    return () => ipcRenderer.off("pet:set-target", listener);
  },
  onModeChanged: (callback: (mode: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, mode: string) => callback(mode);
    ipcRenderer.on("pet:mode-changed", listener);
    return () => ipcRenderer.off("pet:mode-changed", listener);
  },
  onConfigChanged: (callback: (config: Record<string, number>) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, config: Record<string, number>) => callback(config);
    ipcRenderer.on("pet:update-config", listener);
    return () => ipcRenderer.off("pet:update-config", listener);
  },
  onRenderOptionsChanged: (callback: (options: Record<string, boolean | number>) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, options: Record<string, boolean | number>) => callback(options);
    ipcRenderer.on("pet:set-render-options", listener);
    return () => ipcRenderer.off("pet:set-render-options", listener);
  },
  onConfigApplied: (callback: (config: Record<string, number>) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, config: Record<string, number>) => callback(config);
    ipcRenderer.on("pet:config-applied", listener);
    return () => ipcRenderer.off("pet:config-applied", listener);
  },
  onRenderOptionsApplied: (callback: (options: Record<string, boolean | number>) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, options: Record<string, boolean | number>) => callback(options);
    ipcRenderer.on("pet:render-options-applied", listener);
    return () => ipcRenderer.off("pet:render-options-applied", listener);
  },
  onHookStatusChanged: (callback: (status: { available: boolean; message: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: { available: boolean; message: string }) => callback(status);
    ipcRenderer.on("pet:hook-status", listener);
    return () => ipcRenderer.off("pet:hook-status", listener);
  },
  onMouseDiagnosticsChanged: (
    callback: (diagnostics: {
      hookClicks: number;
      hookMoves: number;
      targetsSent: number;
      mode: string;
      lastEvent: string;
    }) => void,
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      diagnostics: { hookClicks: number; hookMoves: number; targetsSent: number; mode: string; lastEvent: string },
    ) => callback(diagnostics);
    ipcRenderer.on("pet:mouse-diagnostics", listener);
    return () => ipcRenderer.off("pet:mouse-diagnostics", listener);
  },
});
