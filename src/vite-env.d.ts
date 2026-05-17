/// <reference types="vite/client" />

interface DesktopPetBridge {
  setClickThrough(enabled: boolean): Promise<boolean>;
  getClickThrough(): Promise<boolean>;
  setAlwaysOnTop(enabled: boolean): Promise<boolean>;
  close(): Promise<void>;
  setMode(mode: string): Promise<void>;
  updateConfig(config: Record<string, number>): Promise<Record<string, number>>;
  updateConfigFire(config: Record<string, number>): void;
  setRenderOptions(options: Record<string, boolean | number>): Promise<Record<string, boolean | number>>;
  setRenderOptionsFire(options: Record<string, boolean | number>): void;
  notifyConfigApplied(config: Record<string, number>): void;
  notifyRenderOptionsApplied(options: Record<string, boolean | number>): void;
  onClickThroughChanged(callback: (enabled: boolean) => void): () => void;
  onCrawlTo(callback: (point: { x: number; y: number }) => void): () => void;
  onTargetChanged(callback: (point: { x: number; y: number; source?: string }) => void): () => void;
  onModeChanged(callback: (mode: string) => void): () => void;
  onConfigChanged(callback: (config: Record<string, number>) => void): () => void;
  onRenderOptionsChanged(callback: (options: Record<string, boolean | number>) => void): () => void;
  onConfigApplied(callback: (config: Record<string, number>) => void): () => void;
  onRenderOptionsApplied(callback: (options: Record<string, boolean | number>) => void): () => void;
  onHookStatusChanged(callback: (status: { available: boolean; message: string }) => void): () => void;
  onMouseDiagnosticsChanged(
    callback: (diagnostics: {
      hookClicks: number;
      hookMoves: number;
      targetsSent: number;
      mode: string;
      lastEvent: string;
    }) => void,
  ): () => void;
}

interface Window {
  desktopPet?: DesktopPetBridge;
  __petRuntime?: {
    setMode(mode: string): void;
    setTarget(point: { x: number; y: number; source?: string }): void;
    updateConfig(config: Record<string, number>): void;
    setRenderOptions(options: Record<string, boolean | number>): void;
  };
}
