import "./styles.css";
import { CentipedeEngine, defaultConfig } from "./engine/creature";
import type { BehaviorMode, CreatureConfig } from "./engine/types";
import { CreatureRenderer, type RenderOptions } from "./ui/renderer";

const root = document.querySelector<HTMLDivElement>("#app");

if (!root) {
  throw new Error("Missing app root.");
}

const view = new URLSearchParams(window.location.search).get("view") === "panel" ? "panel" : "pet";

if (view === "panel") {
  mountPanel(root);
} else {
  mountPet(root);
}

function mountPet(container: HTMLDivElement): void {
  container.className = "pet-view";
  container.innerHTML = `<canvas id="pet-canvas" aria-label="skeletal centipede desktop pet"></canvas>`;

  const canvas = document.querySelector<HTMLCanvasElement>("#pet-canvas");
  if (!canvas) {
    throw new Error("Missing canvas.");
  }

  const engine = new CentipedeEngine();
  const renderer = new CreatureRenderer(canvas);
  const options: RenderOptions = {
    debug: false,
    glow: defaultConfig.glow,
    showBackdrop: false,
  };

  let lastTime = performance.now();
  let activePointerId: number | null = null;
  let dragStarted = false;
  let dragCandidate = false;
  let pointerDownPoint = { x: 0, y: 0 };
  let previousPointerPoint = { x: 0, y: 0 };

  function resize(): void {
    renderer.resize(window.innerWidth, window.innerHeight);
    engine.setBounds({ width: window.innerWidth, height: window.innerHeight });
  }

  function setMode(mode: BehaviorMode): void {
    engine.setMode(mode);
    console.log(`mode ${mode}`);
  }

  function setTarget(point: { x: number; y: number; source?: string }): void {
    if (point.source === "follow") {
      if (dragStarted) return;
      engine.setMode("follow");
    }
    if (point.source === "click" || point.source === "shortcut") {
      engine.setMode("click");
    }
    engine.setTarget({ x: point.x, y: point.y });
  }

  function updateConfig(config: Partial<CreatureConfig>): void {
    engine.updateConfig(config);
    console.log(`config ${JSON.stringify(config)}`);
    window.desktopPet?.notifyConfigApplied(config as Record<string, number>);
  }

  function setRenderOptions(incoming: Record<string, boolean | number>): void {
    if (typeof incoming.debug === "boolean") {
      options.debug = incoming.debug;
    }
    if (typeof incoming.showBackdrop === "boolean") {
      options.showBackdrop = incoming.showBackdrop;
    }
    if (typeof incoming.glow === "number") {
      options.glow = incoming.glow;
      engine.updateConfig({ glow: incoming.glow });
    }
    console.log(`render options ${JSON.stringify(incoming)}`);
    window.desktopPet?.notifyRenderOptionsApplied(incoming);
  }

  function animate(now: number): void {
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    renderer.draw(engine.update(dt), options);
    requestAnimationFrame(animate);
  }

  canvas.addEventListener("pointerdown", (event) => {
    const point = { x: event.clientX, y: event.clientY };
    activePointerId = event.pointerId;
    dragStarted = false;
    dragCandidate = engine.hitTest(point);
    pointerDownPoint = point;
    previousPointerPoint = point;
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!window.desktopPet && activePointerId === null) {
      setTarget({ x: event.clientX, y: event.clientY, source: "follow" });
    }
    if (event.pointerId !== activePointerId || !dragCandidate) {
      return;
    }

    const point = { x: event.clientX, y: event.clientY };
    const movedFromStart = Math.hypot(point.x - pointerDownPoint.x, point.y - pointerDownPoint.y);

    if (!dragStarted && movedFromStart > 5) {
      dragStarted = true;
      setMode("idle");
    }

    if (dragStarted) {
      engine.translate({
        x: point.x - previousPointerPoint.x,
        y: point.y - previousPointerPoint.y,
      });
      previousPointerPoint = point;
    }
  });

  canvas.addEventListener("pointerup", (event) => {
    if (event.pointerId !== activePointerId) {
      return;
    }

    canvas.releasePointerCapture(event.pointerId);

    activePointerId = null;
    dragStarted = false;
    dragCandidate = false;
  });

  canvas.addEventListener("pointercancel", (event) => {
    if (event.pointerId !== activePointerId) {
      return;
    }
    activePointerId = null;
    dragStarted = false;
    dragCandidate = false;
  });

  window.__petRuntime = {
    setMode,
    setTarget,
    updateConfig,
    setRenderOptions,
  };

  window.desktopPet?.onTargetChanged(setTarget);

  window.desktopPet?.onModeChanged((mode) => {
    if (isBehaviorMode(mode)) {
      setMode(mode);
    }
  });

  window.desktopPet?.onConfigChanged((config) => {
    updateConfig(config as Partial<CreatureConfig>);
  });

  window.desktopPet?.onRenderOptionsChanged(setRenderOptions);

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(animate);
}

function mountPanel(container: HTMLDivElement): void {
  container.className = "panel-view";
  container.innerHTML = `
    <section class="panel panel--standalone">
      <header class="panel__header">
        <div>
          <p class="eyebrow">Skeletal Pet</p>
          <h1>Centipede</h1>
        </div>
        <button class="icon-button" id="close-button" title="Close">x</button>
      </header>
      <div class="segmented" aria-label="Mode">
        <button data-mode="idle">Idle</button>
        <button data-mode="click">Click</button>
        <button data-mode="follow" class="is-active">Follow</button>
      </div>
      <label>
        <span>Speed</span>
        <input id="speed" type="range" min="0" max="360" value="${defaultConfig.speed}" />
        <output id="speed-value">${defaultConfig.speed}</output>
      </label>
      <label>
        <span>Segments</span>
        <input id="segments" type="range" min="16" max="48" value="${defaultConfig.segmentCount}" />
        <output id="segments-value">${defaultConfig.segmentCount}</output>
      </label>
      <label>
        <span>Leg Pairs</span>
        <input id="leg-pairs" type="range" min="4" max="36" value="${defaultConfig.legPairs}" />
        <output id="leg-pairs-value">${defaultConfig.legPairs}</output>
      </label>
      <label>
        <span>Leg Len</span>
        <input id="leg-length" type="range" min="12" max="120" value="${defaultConfig.legLength}" />
        <output id="leg-length-value">${defaultConfig.legLength}</output>
      </label>
      <label>
        <span>Glow</span>
        <input id="glow" type="range" min="0" max="220" value="${Math.round(defaultConfig.glow * 100)}" />
        <output id="glow-value">${Math.round(defaultConfig.glow * 100)}</output>
      </label>
      <div class="toggles">
        <label><input id="debug" type="checkbox" /> Debug</label>
        <label><input id="backdrop" type="checkbox" /> Backdrop</label>
        <label><input id="topmost" type="checkbox" checked /> Top</label>
        <label><input id="click-through" type="checkbox" checked /> Pass</label>
      </div>
      <p class="hint" id="hook-status">Starting global mouse hook...</p>
      <p class="hint" id="mouse-diagnostics">Mouse: waiting for events.</p>
      <p class="hint" id="control-status">Controls: ready.</p>
      <p class="hint">Pass keeps the desktop clickable. Ctrl+Alt+P toggles pet drag/debug interaction.</p>
    </section>
  `;

  function setMode(mode: BehaviorMode): void {
    void window.desktopPet?.setMode(mode);
    document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.mode === mode);
    });
  }

  function readModeFromEvent(event: Event): BehaviorMode | null {
    const target = event.target;
    if (!(target instanceof Element)) {
      return null;
    }
    const button = target.closest<HTMLButtonElement>("[data-mode]");
    const mode = button?.dataset.mode;
    return mode && isBehaviorMode(mode) ? mode : null;
  }

  function handleModeIntent(event: Event): void {
    const mode = readModeFromEvent(event);
    if (!mode) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setMode(mode);
  }

  function bindRange(id: string, key: keyof CreatureConfig, transform: (value: number) => number = (value) => value): void {
    const input = document.querySelector<HTMLInputElement>(`#${id}`);
    const output = document.querySelector<HTMLOutputElement>(`#${id}-value`);
    const status = document.querySelector<HTMLParagraphElement>("#control-status");
    const send = (): void => {
      const value = transform(Number(input?.value ?? 0));
      if (output) {
        output.value = String(value);
        output.textContent = String(value);
      }
      console.log(`config request ${String(key)}=${value}`);
      if (status) {
        status.textContent = `Controls: sending ${String(key)} = ${value}`;
      }
      const config = { [key]: value };
      window.desktopPet?.updateConfigFire(config);
      void window.desktopPet?.updateConfig(config).then(() => {
        if (status) {
          status.textContent = `Controls: applied ${String(key)} = ${value}`;
        }
      }).catch((error: unknown) => {
        console.log(`config invoke failed ${String(key)}=${value} ${error instanceof Error ? error.message : String(error)}`);
      });
    };
    input?.addEventListener("input", send);
    input?.addEventListener("change", send);
  }

  function readNumber(id: string): number {
    const input = document.querySelector<HTMLInputElement>(`#${id}`);
    return Number(input?.value ?? 0);
  }

  function sendAllControls(): void {
    const config = {
      speed: readNumber("speed"),
      segmentCount: Math.round(readNumber("segments")),
      legPairs: Math.round(readNumber("leg-pairs")),
      legLength: readNumber("leg-length"),
    };
    const renderOptions = {
      glow: readNumber("glow") / 100,
      debug: !!document.querySelector<HTMLInputElement>("#debug")?.checked,
      showBackdrop: !!document.querySelector<HTMLInputElement>("#backdrop")?.checked,
    };
    console.log(`config bootstrap ${JSON.stringify(config)}`);
    window.desktopPet?.updateConfigFire(config);
    void window.desktopPet?.updateConfig(config);
    window.desktopPet?.setRenderOptionsFire(renderOptions);
    void window.desktopPet?.setRenderOptions(renderOptions);
  }

  document.addEventListener("pointerdown", handleModeIntent, true);
  document.addEventListener("mousedown", handleModeIntent, true);
  document.addEventListener("click", handleModeIntent, true);

  bindRange("speed", "speed");
  bindRange("segments", "segmentCount", Math.round);
  bindRange("leg-pairs", "legPairs", Math.round);
  bindRange("leg-length", "legLength");
  window.setTimeout(sendAllControls, 250);

  document.querySelector<HTMLInputElement>("#glow")?.addEventListener("input", (event) => {
    const glow = Number((event.currentTarget as HTMLInputElement).value) / 100;
    const output = document.querySelector<HTMLOutputElement>("#glow-value");
    if (output) {
      output.value = String(Math.round(glow * 100));
      output.textContent = String(Math.round(glow * 100));
    }
    console.log(`render request glow=${glow}`);
    window.desktopPet?.setRenderOptionsFire({ glow });
    void window.desktopPet?.setRenderOptions({ glow }).catch((error: unknown) => {
      console.log(`render invoke failed glow=${glow} ${error instanceof Error ? error.message : String(error)}`);
    });
  });

  document.querySelector<HTMLInputElement>("#debug")?.addEventListener("change", (event) => {
    const options = { debug: (event.currentTarget as HTMLInputElement).checked };
    window.desktopPet?.setRenderOptionsFire(options);
    void window.desktopPet?.setRenderOptions(options);
  });

  document.querySelector<HTMLInputElement>("#backdrop")?.addEventListener("change", (event) => {
    const options = { showBackdrop: (event.currentTarget as HTMLInputElement).checked };
    window.desktopPet?.setRenderOptionsFire(options);
    void window.desktopPet?.setRenderOptions(options);
  });

  document.querySelector<HTMLInputElement>("#topmost")?.addEventListener("change", (event) => {
    void window.desktopPet?.setAlwaysOnTop((event.currentTarget as HTMLInputElement).checked);
  });

  const clickThroughToggle = document.querySelector<HTMLInputElement>("#click-through");
  clickThroughToggle?.addEventListener("change", (event) => {
    void window.desktopPet?.setClickThrough((event.currentTarget as HTMLInputElement).checked);
  });

  void window.desktopPet?.getClickThrough().then((enabled) => {
    if (clickThroughToggle) {
      clickThroughToggle.checked = enabled;
    }
  });

  window.desktopPet?.onClickThroughChanged((enabled) => {
    if (clickThroughToggle) {
      clickThroughToggle.checked = enabled;
    }
  });

  document.querySelector<HTMLButtonElement>("#close-button")?.addEventListener("click", () => {
    void window.desktopPet?.close();
  });

  window.desktopPet?.onModeChanged((mode) => {
    if (isBehaviorMode(mode)) {
      document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) => {
        button.classList.toggle("is-active", button.dataset.mode === mode);
      });
    }
  });

  window.desktopPet?.onHookStatusChanged((status) => {
    const statusElement = document.querySelector<HTMLParagraphElement>("#hook-status");
    if (statusElement) {
      statusElement.textContent = status.available ? "Global mouse hook active." : `Hook unavailable: ${status.message}`;
      statusElement.classList.toggle("is-warning", !status.available);
    }
  });

  window.desktopPet?.onMouseDiagnosticsChanged((diagnostics) => {
    const diagnosticsElement = document.querySelector<HTMLParagraphElement>("#mouse-diagnostics");
    if (diagnosticsElement) {
      diagnosticsElement.textContent = `Mouse: mode ${diagnostics.mode}, clicks ${diagnostics.hookClicks}, moves ${diagnostics.hookMoves}, targets ${diagnostics.targetsSent}. ${diagnostics.lastEvent}`;
    }
  });

  window.desktopPet?.onConfigApplied((config) => {
    const status = document.querySelector<HTMLParagraphElement>("#control-status");
    if (status) {
      const [key, value] = Object.entries(config)[0] ?? ["config", ""];
      status.textContent = `Controls: pet applied ${key} = ${value}`;
    }
  });

  window.desktopPet?.onRenderOptionsApplied((options) => {
    const status = document.querySelector<HTMLParagraphElement>("#control-status");
    if (status) {
      const [key, value] = Object.entries(options)[0] ?? ["render", ""];
      status.textContent = `Controls: pet applied ${key} = ${value}`;
    }
  });
}

function isBehaviorMode(mode: string): mode is BehaviorMode {
  return mode === "idle" || mode === "click" || mode === "follow";
}
