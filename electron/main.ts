import { app, BrowserWindow, Menu, globalShortcut, ipcMain, screen } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let petWindow: BrowserWindow | null = null;
let panelWindow: BrowserWindow | null = null;
let clickThrough = true;
let petMode: PetMode = "idle";
let hookStatus: HookStatus = { available: false, message: "Global mouse hook is starting." };
let hookStarted = false;
let lastFollowAt = 0;
let lastClickAt = 0;
let followPoller: NodeJS.Timeout | null = null;
let panelControlPoller: NodeJS.Timeout | null = null;
let configState: Record<string, number> = {};
let renderOptionsState: Record<string, boolean | number> = {};
let diagnostics: MouseDiagnostics = {
  hookClicks: 0,
  hookMoves: 0,
  targetsSent: 0,
  mode: "idle",
  lastEvent: "none",
};

const isDev = !app.isPackaged;
const FOLLOW_THROTTLE_MS = 33;
const PET_WINDOW_TOP_HIDE = 72;

type PetMode = "idle" | "click" | "follow";

interface HookStatus {
  available: boolean;
  message: string;
}

interface MouseHookEvent {
  x: number;
  y: number;
  button?: unknown;
  clicks?: number;
}

interface MouseDiagnostics {
  hookClicks: number;
  hookMoves: number;
  targetsSent: number;
  mode: PetMode;
  lastEvent: string;
}

interface UiohookLike {
  on(event: "click" | "mousedown" | "mousemove", listener: (event: MouseHookEvent) => void): UiohookLike;
  start(): void;
  stop?: () => void;
}

let mouseHook: UiohookLike | null = null;

function appUrl(view: "pet" | "panel"): string {
  if (isDev) {
    const port = process.env.PET_DEV_PORT ?? "5188";
    return `http://127.0.0.1:${port}/?view=${view}`;
  }
  return `file://${path.join(__dirname, "../dist/index.html")}?view=${view}`;
}

function createPetWindow(): void {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { x, y, width, height } = primaryDisplay.bounds;

  petWindow = new BrowserWindow({
    x,
    y: y - PET_WINDOW_TOP_HIDE,
    width,
    height: height + PET_WINDOW_TOP_HIDE,
    transparent: true,
    frame: false,
    thickFrame: false,
    autoHideMenuBar: true,
    focusable: false,
    movable: false,
    resizable: false,
    fullscreenable: false,
    maximizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    title: "",
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  petWindow.removeMenu();
  petWindow.setMenuBarVisibility(false);
  petWindow.setAlwaysOnTop(true, "screen-saver");
  petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  petWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    petWindow?.setTitle("");
  });
  petWindow.webContents.on("console-message", (_event, _level, message) => {
    console.log(`[pet-renderer] ${message}`);
  });
  void petWindow.loadURL(appUrl("pet"));

  petWindow.webContents.once("did-finish-load", () => {
    setClickThrough(true);
    sendModeToWindows();
    sendHookStatusToWindows();
    if (Object.keys(configState).length > 0) {
      sendConfigToPet(configState);
    }
    if (Object.keys(renderOptionsState).length > 0) {
      sendRenderOptionsToPet(renderOptionsState);
    }
  });

  petWindow.on("closed", () => {
    petWindow = null;
  });
}

function fitWindowToPrimaryDisplay(): void {
  const display = screen.getPrimaryDisplay();
  petWindow?.setBounds({
    x: display.bounds.x,
    y: display.bounds.y - PET_WINDOW_TOP_HIDE,
    width: display.bounds.width,
    height: display.bounds.height + PET_WINDOW_TOP_HIDE,
  });
  positionPanelWindow();
}

function createPanelWindow(): void {
  panelWindow = new BrowserWindow({
    width: 330,
    height: 430,
    minWidth: 300,
    minHeight: 390,
    transparent: true,
    frame: false,
    thickFrame: false,
    autoHideMenuBar: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    title: "",
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  panelWindow.removeMenu();
  panelWindow.setMenuBarVisibility(false);
  panelWindow.setAlwaysOnTop(true, "screen-saver");
  panelWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  panelWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    panelWindow?.setTitle("");
  });
  panelWindow.webContents.on("console-message", (_event, _level, message) => {
    console.log(`[panel-renderer] ${message}`);
  });
  positionPanelWindow();
  void panelWindow.loadURL(appUrl("panel"));

  panelWindow.webContents.once("did-finish-load", () => {
    sendModeToWindows();
    sendHookStatusToWindows();
    panelWindow?.webContents.send("window:click-through-changed", clickThrough);
    startPanelControlPolling();
  });

  panelWindow.on("closed", () => {
    stopPanelControlPolling();
    panelWindow = null;
  });
}

function positionPanelWindow(): void {
  if (!panelWindow) {
    return;
  }
  const { workArea } = screen.getPrimaryDisplay();
  const bounds = panelWindow.getBounds();
  panelWindow.setBounds({
    x: workArea.x + workArea.width - bounds.width - 16,
    y: workArea.y + workArea.height - bounds.height - 16,
    width: bounds.width,
    height: bounds.height,
  });
}

function setClickThrough(enabled: boolean): boolean {
  clickThrough = enabled;
  petWindow?.setIgnoreMouseEvents(clickThrough, { forward: true });
  petWindow?.webContents.send("window:click-through-changed", clickThrough);
  panelWindow?.webContents.send("window:click-through-changed", clickThrough);
  return clickThrough;
}

function isPetMode(value: string): value is PetMode {
  return value === "idle" || value === "click" || value === "follow";
}

function setPetMode(mode: PetMode): PetMode {
  petMode = mode;
  diagnostics = {
    ...diagnostics,
    mode,
    lastEvent: `mode ${mode}`,
  };
  console.log(`[pet] mode=${mode}`);
  sendModeToWindows();
  sendDiagnosticsToPanel();
  updateFollowPolling();

  if (petMode === "follow") {
    sendTargetFromScreenPoint(screen.getCursorScreenPoint(), "follow");
  }

  return petMode;
}

function sendModeToWindows(): void {
  petWindow?.webContents.send("pet:mode-changed", petMode);
  panelWindow?.webContents.send("pet:mode-changed", petMode);
}

function sendHookStatusToWindows(): void {
  panelWindow?.webContents.send("pet:hook-status", hookStatus);
}

function sendDiagnosticsToPanel(): void {
  panelWindow?.webContents.send("pet:mouse-diagnostics", diagnostics);
}

function screenPointToPetPoint(point: { x: number; y: number }): { x: number; y: number } {
  const bounds = petWindow?.getBounds() ?? screen.getPrimaryDisplay().bounds;
  return {
    x: point.x - bounds.x,
    y: point.y - bounds.y,
  };
}

function isInPanelWindow(point: { x: number; y: number }): boolean {
  if (!panelWindow || panelWindow.isDestroyed()) {
    return false;
  }

  const bounds = panelWindow.getBounds();
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

function getPanelLocalPoint(point: { x: number; y: number }): { x: number; y: number } | null {
  if (!panelWindow || panelWindow.isDestroyed()) {
    return null;
  }

  const bounds = panelWindow.getBounds();
  return {
    x: point.x - bounds.x,
    y: point.y - bounds.y,
  };
}

function trySetPanelModeFromScreenPoint(point: { x: number; y: number }): void {
  if (!panelWindow || panelWindow.isDestroyed()) {
    return;
  }

  const local = getPanelLocalPoint(point);
  if (!local) {
    return;
  }

  const script = `
    (() => {
      const element = document.elementFromPoint(${Math.round(local.x)}, ${Math.round(local.y)});
      const button = element?.closest?.("[data-mode]");
      return button?.dataset?.mode ?? null;
    })()
  `;

  void panelWindow.webContents
    .executeJavaScript(script, true)
    .then((mode: unknown) => {
      if (typeof mode === "string" && isPetMode(mode)) {
        console.log(`[pet] panel global hit mode=${mode}`);
        setPetMode(mode);
      }
    })
    .catch((error: unknown) => {
      console.error("[pet] panel hit-test failed", error);
    });
}

function sendTargetFromScreenPoint(point: { x: number; y: number }, source: "click" | "follow" | "shortcut"): void {
  if (!petWindow || petWindow.isDestroyed()) {
    return;
  }

  const localPoint = screenPointToPetPoint(point);
  diagnostics = {
    ...diagnostics,
    targetsSent: diagnostics.targetsSent + 1,
    lastEvent: `${source} target ${Math.round(point.x)},${Math.round(point.y)}`,
  };
  console.log(`[pet] target source=${source} screen=${Math.round(point.x)},${Math.round(point.y)} local=${Math.round(localPoint.x)},${Math.round(localPoint.y)}`);
  sendDiagnosticsToPanel();
  petWindow.webContents.send("pet:set-target", {
    ...localPoint,
    source,
  });
  void petWindow.webContents
    .executeJavaScript(`window.__petRuntime?.setTarget(${JSON.stringify({ ...localPoint, source })})`, true)
    .catch((error: unknown) => {
      console.error("[pet] direct renderer target failed", error);
    });
}

function sendConfigToPet(config: Record<string, number>): Record<string, number> {
  configState = { ...configState, ...config };
  console.log(`[pet] config update ${JSON.stringify(config)}`);

  if (!petWindow || petWindow.isDestroyed()) {
    return config;
  }

  petWindow.webContents.send("pet:update-config", config);
  void petWindow.webContents
    .executeJavaScript(`window.__petRuntime?.updateConfig(${JSON.stringify(config)})`, true)
    .catch((error: unknown) => {
      console.error("[pet] direct renderer config failed", error);
    });

  return config;
}

function sendRenderOptionsToPet(options: Record<string, boolean | number>): Record<string, boolean | number> {
  renderOptionsState = { ...renderOptionsState, ...options };
  console.log(`[pet] render options ${JSON.stringify(options)}`);

  if (!petWindow || petWindow.isDestroyed()) {
    return options;
  }

  petWindow.webContents.send("pet:set-render-options", options);
  void petWindow.webContents
    .executeJavaScript(`window.__petRuntime?.setRenderOptions(${JSON.stringify(options)})`, true)
    .catch((error: unknown) => {
      console.error("[pet] direct renderer render options failed", error);
    });

  return options;
}

function hasNumberChanges(next: Record<string, number>, current: Record<string, number>): boolean {
  return Object.entries(next).some(([key, value]) => Math.abs((current[key] ?? Number.NaN) - value) > 0.001);
}

function hasRenderOptionChanges(
  next: Record<string, boolean | number>,
  current: Record<string, boolean | number>,
): boolean {
  return Object.entries(next).some(([key, value]) => {
    const previous = current[key];
    if (typeof value === "number" && typeof previous === "number") {
      return Math.abs(previous - value) > 0.001;
    }
    return previous !== value;
  });
}

function startPanelControlPolling(): void {
  stopPanelControlPolling();
  panelControlPoller = setInterval(() => {
    void syncPanelControlsFromDom().catch((error: unknown) => {
      console.error("[pet] panel control polling failed", error);
    });
  }, 120);
}

function stopPanelControlPolling(): void {
  if (panelControlPoller) {
    clearInterval(panelControlPoller);
    panelControlPoller = null;
  }
}

async function syncPanelControlsFromDom(): Promise<void> {
  if (!panelWindow || panelWindow.isDestroyed()) {
    return;
  }

  const state = await panelWindow.webContents.executeJavaScript(
    `(() => {
      const num = (id) => {
        const element = document.getElementById(id);
        return element ? Number(element.valueAsNumber ?? element.value) : undefined;
      };
      const bool = (id) => {
        const element = document.getElementById(id);
        return !!element?.checked;
      };
      const config = {
        speed: num("speed"),
        segmentCount: Math.round(num("segments")),
        legPairs: Math.round(num("leg-pairs")),
        legLength: num("leg-length")
      };
      const renderOptions = {
        glow: num("glow") / 100,
        debug: bool("debug"),
        showBackdrop: bool("backdrop")
      };
      return { config, renderOptions };
    })()`,
    true,
  );

  if (!state || typeof state !== "object") {
    return;
  }

  const incomingConfig = (state as { config?: Record<string, unknown> }).config ?? {};
  const config: Record<string, number> = {};
  for (const [key, value] of Object.entries(incomingConfig)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      config[key] = value;
    }
  }

  if (Object.keys(config).length > 0 && hasNumberChanges(config, configState)) {
    console.log(`[pet] panel DOM config ${JSON.stringify(config)}`);
    sendConfigToPet(config);
  }

  const incomingOptions = (state as { renderOptions?: Record<string, unknown> }).renderOptions ?? {};
  const renderOptions: Record<string, boolean | number> = {};
  for (const [key, value] of Object.entries(incomingOptions)) {
    if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
      renderOptions[key] = value;
    }
  }

  if (Object.keys(renderOptions).length > 0 && hasRenderOptionChanges(renderOptions, renderOptionsState)) {
    console.log(`[pet] panel DOM render options ${JSON.stringify(renderOptions)}`);
    sendRenderOptionsToPet(renderOptions);
  }
}

function handleGlobalClick(event: MouseHookEvent): void {
  diagnostics = {
    ...diagnostics,
    hookClicks: diagnostics.hookClicks + 1,
    lastEvent: `mouse down/click ${Math.round(event.x)},${Math.round(event.y)} button=${String(event.button)}`,
  };
  console.log(`[pet] hook click mode=${petMode} button=${String(event.button)} at=${Math.round(event.x)},${Math.round(event.y)}`);
  sendDiagnosticsToPanel();

  const now = Date.now();
  if (now - lastClickAt < 80) {
    return;
  }
  lastClickAt = now;

  const point = { x: event.x, y: event.y };
  if (isInPanelWindow(point)) {
    trySetPanelModeFromScreenPoint(point);
    return;
  }

  if (petMode !== "click") {
    return;
  }

  sendTargetFromScreenPoint(point, "click");
}

function handleGlobalMouseMove(event: MouseHookEvent): void {
  diagnostics = {
    ...diagnostics,
    hookMoves: diagnostics.hookMoves + 1,
  };

  if (petMode !== "follow") {
    return;
  }

  const now = Date.now();
  if (now - lastFollowAt < FOLLOW_THROTTLE_MS) {
    return;
  }
  lastFollowAt = now;

  const point = { x: event.x, y: event.y };
  if (isInPanelWindow(point)) {
    return;
  }

  sendTargetFromScreenPoint(point, "follow");
}

function updateFollowPolling(): void {
  if (followPoller) {
    clearInterval(followPoller);
    followPoller = null;
  }

  if (petMode !== "follow") {
    return;
  }

  followPoller = setInterval(() => {
    const point = screen.getCursorScreenPoint();
    if (!isInPanelWindow(point)) {
      sendTargetFromScreenPoint(point, "follow");
    }
  }, FOLLOW_THROTTLE_MS);
}

async function startMouseHook(): Promise<void> {
  if (hookStarted) {
    return;
  }
  hookStarted = true;

  try {
    const module = await import("uiohook-napi");
    mouseHook = module.uIOhook as UiohookLike;
    mouseHook.on("click", handleGlobalClick);
    mouseHook.on("mousedown", handleGlobalClick);
    mouseHook.on("mousemove", handleGlobalMouseMove);
    mouseHook.start();
    hookStatus = { available: true, message: "Global mouse hook is active." };
    console.log("[pet] global mouse hook active");
  } catch (error) {
    hookStatus = {
      available: false,
      message: error instanceof Error ? error.message : "Global mouse hook failed to start.",
    };
    console.error("[pet] global mouse hook failed", error);
  }

  sendHookStatusToWindows();
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createPetWindow();
  createPanelWindow();
  void startMouseHook();
  screen.on("display-metrics-changed", fitWindowToPrimaryDisplay);
  globalShortcut.register("Control+Alt+P", () => {
    setClickThrough(!clickThrough);
  });
  globalShortcut.register("Control+Alt+1", () => {
    setPetMode("idle");
  });
  globalShortcut.register("Control+Alt+2", () => {
    setPetMode("click");
  });
  globalShortcut.register("Control+Alt+3", () => {
    setPetMode("follow");
  });
  globalShortcut.register("Control+Alt+C", () => {
    sendTargetFromScreenPoint(screen.getCursorScreenPoint(), "shortcut");
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createPetWindow();
      createPanelWindow();
    }
  });
});

app.on("will-quit", () => {
  if (followPoller) {
    clearInterval(followPoller);
  }
  stopPanelControlPolling();
  mouseHook?.stop?.();
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

ipcMain.handle("window:set-click-through", (_event, enabled: boolean) => {
  return setClickThrough(enabled);
});

ipcMain.handle("window:get-click-through", () => clickThrough);

ipcMain.handle("window:set-always-on-top", (_event, enabled: boolean) => {
  petWindow?.setAlwaysOnTop(enabled, "screen-saver");
  panelWindow?.setAlwaysOnTop(enabled, "screen-saver");
  return enabled;
});

ipcMain.handle("window:close", () => {
  petWindow?.close();
  panelWindow?.close();
});

ipcMain.handle("pet:set-mode", (_event, mode: string) => {
  console.log(`[pet] panel requested mode=${mode}`);
  if (!isPetMode(mode)) {
    return petMode;
  }
  return setPetMode(mode);
});

ipcMain.on("pet:set-mode-fire", (_event, mode: string) => {
  console.log(`[pet] panel sent mode=${mode}`);
  if (isPetMode(mode)) {
    setPetMode(mode);
  }
});

ipcMain.handle("pet:update-config", (_event, config: Record<string, number>) => {
  return sendConfigToPet(config);
});

ipcMain.on("pet:update-config-fire", (_event, config: Record<string, number>) => {
  sendConfigToPet(config);
});

ipcMain.handle("pet:set-render-options", (_event, options: Record<string, boolean | number>) => {
  return sendRenderOptionsToPet(options);
});

ipcMain.on("pet:set-render-options-fire", (_event, options: Record<string, boolean | number>) => {
  sendRenderOptionsToPet(options);
});

ipcMain.on("pet:config-applied", (_event, config: Record<string, number>) => {
  console.log(`[pet] renderer applied config ${JSON.stringify(config)}`);
  panelWindow?.webContents.send("pet:config-applied", config);
});

ipcMain.on("pet:render-options-applied", (_event, options: Record<string, boolean | number>) => {
  console.log(`[pet] renderer applied render options ${JSON.stringify(options)}`);
  panelWindow?.webContents.send("pet:render-options-applied", options);
});
