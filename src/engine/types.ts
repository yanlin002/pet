import type { Vec2 } from "./vector";

export type BehaviorMode = "idle" | "click" | "follow";
export type LegStepState = "idle" | "left" | "right";

export interface CreatureConfig {
  segmentCount: number;
  segmentLength: number;
  legPairs: number;
  legLength: number;
  speed: number;
  damping: number;
  turnResponsiveness: number;
  bodyWave: number;
  glow: number;
  stepDuration: number;
  stepTriggerDistance: number;
  strideLength: number;
  gaitFrequency: number;
  phaseSpacing: number;
  footLift: number;
  bodyWidth: number;
}

export interface SegmentState {
  position: Vec2;
  angle: number;
  velocity: Vec2;
}

export interface LegState {
  side: -1 | 1;
  segmentIndex: number;
  root: Vec2;
  knee: Vec2;
  foot: Vec2;
  defaultFoot: Vec2;
  plantedFoot: Vec2;
  targetFoot: Vec2;
  stepStartFoot: Vec2;
  localRoot: Vec2;
  localDefaultFoot: Vec2;
  stepping: boolean;
  stepProgress: number;
  phaseOffset: number;
  lastPhase: number;
  wasSwinging: boolean;
  stepState: LegStepState;
  chainPoints: Vec2[];
}

export interface CreatureSnapshot {
  config: CreatureConfig;
  mode: BehaviorMode;
  target: Vec2;
  head: Vec2;
  segments: SegmentState[];
  legs: LegState[];
  debugText: string;
}

export interface Bounds {
  width: number;
  height: number;
}
