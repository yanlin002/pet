import {
  add,
  clamp,
  distance,
  fromAngle,
  length,
  lerp,
  normalize,
  perpendicular,
  scale,
  sub,
  vec,
  type Vec2,
} from "./vector";
import { IKChain2D } from "./ikChain";
import type {
  BehaviorMode,
  Bounds,
  CreatureConfig,
  CreatureSnapshot,
  LegState,
  LegStepState,
  SegmentState,
} from "./types";

const EDGE_PADDING = 72;

interface LegPairState {
  segmentIndex: number;
  state: LegStepState;
  moveLerp: number;
  left: LegState;
  right: LegState;
  chainLeft: IKChain2D;
  chainRight: IKChain2D;
}

export const defaultConfig: CreatureConfig = {
  segmentCount: 31,
  segmentLength: 15,
  legPairs: 19,
  legLength: 42,
  speed: 150,
  damping: 0.88,
  turnResponsiveness: 7.5,
  bodyWave: 0.18,
  glow: 0.85,
  stepDuration: 0.22,
  stepTriggerDistance: 22,
  strideLength: 34,
  gaitFrequency: 1.9,
  phaseSpacing: 0.125,
  footLift: 10,
  bodyWidth: 9,
};

export class CentipedeEngine {
  private config: CreatureConfig;
  private mode: BehaviorMode = "idle";
  private bounds: Bounds = { width: 960, height: 640 };
  private bodyChain = new IKChain2D();
  private segments: SegmentState[] = [];
  private legPairs: LegPairState[] = [];
  private target: Vec2 = vec(500, 300);
  private velocity: Vec2 = vec();
  private time = 0;
  private hasTarget = false;

  constructor(config: CreatureConfig = defaultConfig) {
    this.config = { ...config };
    this.rebuild(this.bounds);
  }

  setBounds(bounds: Bounds): void {
    this.bounds = {
      width: Math.max(320, bounds.width),
      height: Math.max(240, bounds.height),
    };
    if (this.segments.length === 0) {
      this.rebuild(this.bounds);
    }
    this.target = this.keepInBounds(this.target);
  }

  setMode(mode: BehaviorMode): void {
    this.mode = mode;
    if (mode === "idle") {
      this.hasTarget = false;
    }
  }

  setTarget(target: Vec2): void {
    this.target = this.keepInBounds(target);
    this.hasTarget = true;
    if (this.mode === "idle") {
      this.mode = "click";
    }
  }

  translate(delta: Vec2): void {
    if (Math.abs(delta.x) < 0.001 && Math.abs(delta.y) < 0.001) {
      return;
    }

    const nextHead = this.keepInBounds(add(this.segments[0]?.position ?? vec(), delta));
    const applied = sub(nextHead, this.segments[0]?.position ?? nextHead);

    this.bodyChain.translate(applied);
    for (const segment of this.segments) {
      segment.position = add(segment.position, applied);
      segment.velocity = vec();
    }

    for (const pair of this.legPairs) {
      this.translateLeg(pair.left, applied);
      this.translateLeg(pair.right, applied);
      pair.chainLeft.translate(applied);
      pair.chainRight.translate(applied);
      pair.state = "idle";
      pair.moveLerp = 0;
    }

    this.target = add(this.target, applied);
    this.hasTarget = false;
    this.velocity = vec();
    this.mode = "idle";
  }

  hitTest(point: Vec2, radius = 34): boolean {
    return (
      this.segments.some((segment) => distance(segment.position, point) <= radius) ||
      this.legs.some((leg) => leg.chainPoints.some((joint) => distance(joint, point) <= radius * 0.62))
    );
  }

  updateConfig(partial: Partial<CreatureConfig>): void {
    const previous = this.config;
    this.config = { ...this.config, ...partial };
    if (
      this.config.segmentCount !== previous.segmentCount ||
      this.config.segmentLength !== previous.segmentLength ||
      this.config.legPairs !== previous.legPairs ||
      this.config.legLength !== previous.legLength ||
      this.config.bodyWidth !== previous.bodyWidth
    ) {
      this.rebuild(this.bounds);
    }
  }

  update(dt: number): CreatureSnapshot {
    const safeDt = clamp(dt, 0.001, 0.05);
    this.time += safeDt;

    const target = this.resolveBehaviorTarget(safeDt);
    const headPosition = this.advanceHead(target, safeDt);
    this.bodyChain.moveHeadTo(headPosition);
    this.syncSegmentsFromBodyChain();
    this.updateLegPairs(safeDt);

    return this.snapshot();
  }

  private get legs(): LegState[] {
    return this.legPairs.flatMap((pair) => [pair.left, pair.right]);
  }

  private rebuild(bounds: Bounds): void {
    const center = vec(bounds.width * 0.52, bounds.height * 0.52);
    this.bodyChain = new IKChain2D();
    this.segments = [];

    for (let index = 0; index < this.config.segmentCount; index += 1) {
      const position = vec(center.x - index * this.config.segmentLength, center.y + Math.sin(index * 0.45) * 18);
      this.bodyChain.addNode(position);
      this.segments.push({
        position,
        angle: 0,
        velocity: vec(),
      });
    }

    this.target = add(center, vec(160, 0));
    this.velocity = vec();
    this.syncSegmentsFromBodyChain();
    this.legPairs = [];

    for (let pairIndex = 0; pairIndex < this.config.legPairs; pairIndex += 1) {
      const segmentIndex = Math.round(
        2 + (pairIndex / Math.max(1, this.config.legPairs - 1)) * (this.config.segmentCount - 5),
      );
      this.legPairs.push(this.createLegPair(segmentIndex, pairIndex));
    }
  }

  private createLegPair(segmentIndex: number, pairIndex: number): LegPairState {
    const left = this.createLeg(segmentIndex, -1, pairIndex);
    const right = this.createLeg(segmentIndex, 1, pairIndex);
    const chainLeft = this.createLegChain(left.root, left.foot, -1);
    const chainRight = this.createLegChain(right.root, right.foot, 1);

    return {
      segmentIndex,
      state: "idle",
      moveLerp: 0,
      left,
      right,
      chainLeft,
      chainRight,
    };
  }

  private createLeg(segmentIndex: number, side: -1 | 1, pairIndex: number): LegState {
    const bodyWidth = this.config.bodyWidth;
    const localRoot = vec(side * bodyWidth, this.config.segmentLength * 0.52);
    const localDefaultFoot = vec(side * (bodyWidth + this.config.legLength * 0.75), 0);
    const segment = this.segments[segmentIndex] ?? this.segments[0];
    const root = this.localToWorld(segment, localRoot);
    const foot = this.localToWorld(segment, localDefaultFoot);
    const chainPoints = this.createLegRestPoints(root, foot, side);

    return {
      side,
      segmentIndex,
      root,
      knee: chainPoints[1] ?? lerp(root, foot, 0.35),
      foot,
      defaultFoot: foot,
      plantedFoot: foot,
      targetFoot: foot,
      stepStartFoot: foot,
      localRoot,
      localDefaultFoot,
      stepping: false,
      stepProgress: 0,
      phaseOffset: pairIndex * this.config.phaseSpacing + (side === 1 ? 0.5 : 0),
      lastPhase: 0,
      wasSwinging: false,
      stepState: "idle",
      chainPoints,
    };
  }

  private createLegChain(root: Vec2, foot: Vec2, side: -1 | 1): IKChain2D {
    const chain = new IKChain2D();
    for (const point of this.createLegRestPoints(root, foot, side)) {
      chain.addNode(point);
    }
    return chain;
  }

  private createLegRestPoints(root: Vec2, foot: Vec2, side: -1 | 1): Vec2[] {
    const direction = normalize(sub(foot, root));
    const normal = scale(perpendicular(direction), side);
    const span = Math.max(distance(root, foot), this.config.legLength * 0.72);
    const femur = add(add(root, scale(direction, span * 0.28)), scale(normal, this.config.legLength * 0.2));
    const tibia = add(add(root, scale(direction, span * 0.64)), scale(normal, -this.config.legLength * 0.08));
    return [root, femur, tibia, foot];
  }

  private resolveBehaviorTarget(dt: number): Vec2 {
    const head = this.segments[0]?.position ?? vec();

    if (this.mode === "idle" || !this.hasTarget) {
      const drift = vec(Math.cos(this.time * 0.7) * 42, Math.sin(this.time * 0.52) * 28);
      this.target = this.keepInBounds(add(this.target, scale(sub(add(head, drift), this.target), dt * 0.9)));
      return this.target;
    }

    if (this.mode === "click" && distance(head, this.target) < 34) {
      this.hasTarget = false;
    }

    return this.target;
  }

  private advanceHead(target: Vec2, dt: number): Vec2 {
    const head = this.segments[0];
    if (!head) {
      return vec();
    }

    const toTarget = sub(target, head.position);
    const targetDistance = length(toTarget);
    if (this.config.speed <= 0.001) {
      this.velocity = vec();
      return head.position;
    }

    const minApproach = this.mode === "follow" ? 0.38 : 0.18;
    const desired = scale(normalize(toTarget), this.config.speed * clamp(targetDistance / 90, minApproach, 1.15));

    this.velocity = lerp(this.velocity, desired, clamp(dt * this.config.turnResponsiveness, 0, 1));
    const drag = this.mode === "idle" ? this.config.damping : 0.985;
    this.velocity = scale(this.velocity, Math.pow(drag, dt * 60));
    return this.keepInBounds(add(head.position, scale(this.velocity, dt)));
  }

  private syncSegmentsFromBodyChain(): void {
    for (let index = 0; index < this.segments.length; index += 1) {
      const position = this.bodyChain.getPosition(index);
      const previousPosition = this.segments[index].position;
      const next = index > 0 ? this.bodyChain.getPosition(index - 1) : this.bodyChain.getPosition(index + 1);
      const direction = index > 0 ? sub(next, position) : sub(position, next);
      this.segments[index] = {
        position,
        angle: Math.atan2(direction.y, direction.x),
        velocity: sub(position, previousPosition),
      };
    }
  }

  private updateLegPairs(dt: number): void {
    for (let index = 0; index < this.legPairs.length; index += 1) {
      const pair = this.legPairs[index];
      const previousPair = this.legPairs[index - 1];
      this.updateLegPair(pair, previousPair, dt);
    }
  }

  private updateLegPair(pair: LegPairState, previousPair: LegPairState | undefined, dt: number): void {
    const segment = this.segments[pair.segmentIndex];
    if (!segment) {
      return;
    }

    this.updateLegAnchors(pair.left, segment);
    this.updateLegAnchors(pair.right, segment);

    if (pair.state === "idle") {
      this.solveLegTo(pair.chainLeft, pair.left, pair.left.plantedFoot);
      this.solveLegTo(pair.chainRight, pair.right, pair.right.plantedFoot);
      pair.left.stepping = false;
      pair.right.stepping = false;
      pair.left.stepState = "idle";
      pair.right.stepState = "idle";

      const distLeft = distance(pair.left.plantedFoot, pair.left.defaultFoot);
      const distRight = distance(pair.right.plantedFoot, pair.right.defaultFoot);
      const threshold = Math.max(this.config.stepTriggerDistance, this.config.legLength * 0.48);
      const desiredState = this.chooseStepSide(distLeft, distRight, threshold, previousPair?.state);

      if (desiredState) {
        pair.state = desiredState;
        pair.moveLerp = 0;
        const leg = desiredState === "left" ? pair.left : pair.right;
        leg.stepStartFoot = leg.plantedFoot;
        leg.targetFoot = leg.defaultFoot;
      }

      return;
    }

    pair.moveLerp = Math.min(1, pair.moveLerp + dt / Math.max(0.05, this.config.stepDuration));
    const movingLeg = pair.state === "left" ? pair.left : pair.right;
    const plantedLeg = pair.state === "left" ? pair.right : pair.left;
    const movingChain = pair.state === "left" ? pair.chainLeft : pair.chainRight;
    const plantedChain = pair.state === "left" ? pair.chainRight : pair.chainLeft;
    const movingFoot = this.interpolateFoot(movingLeg.stepStartFoot, movingLeg.targetFoot, pair.moveLerp, movingLeg.side);

    movingLeg.stepping = true;
    movingLeg.stepProgress = pair.moveLerp;
    movingLeg.stepState = pair.state;
    movingLeg.foot = movingFoot;
    plantedLeg.stepping = false;
    plantedLeg.stepProgress = 0;
    plantedLeg.stepState = "idle";

    this.solveLegTo(movingChain, movingLeg, movingFoot);
    this.solveLegTo(plantedChain, plantedLeg, plantedLeg.plantedFoot);

    if (pair.moveLerp >= 1) {
      movingLeg.plantedFoot = movingChain.getPosition(movingChain.size - 1);
      movingLeg.foot = movingLeg.plantedFoot;
      movingLeg.stepping = false;
      movingLeg.stepProgress = 0;
      movingLeg.stepState = "idle";
      pair.state = "idle";
      pair.moveLerp = 0;
    }
  }

  private chooseStepSide(
    distLeft: number,
    distRight: number,
    threshold: number,
    previousState: LegStepState | undefined,
  ): LegStepState | null {
    if (distLeft <= threshold && distRight <= threshold) {
      return null;
    }

    let state: LegStepState = distLeft >= distRight ? "left" : "right";
    if (previousState === "left") {
      state = "right";
    } else if (previousState === "right") {
      state = "left";
    }
    return state;
  }

  private updateLegAnchors(leg: LegState, segment: SegmentState): void {
    leg.root = this.localToWorld(segment, leg.localRoot);
    leg.defaultFoot = this.localToWorld(segment, leg.localDefaultFoot);
    if (!leg.stepping) {
      leg.targetFoot = leg.defaultFoot;
    }
  }

  private solveLegTo(chain: IKChain2D, leg: LegState, footTarget: Vec2): void {
    chain.pointTailTo(leg.root, footTarget);
    const last = chain.size - 1;
    leg.root = chain.getPosition(0);
    leg.knee = chain.getPosition(Math.min(1, last));
    leg.foot = chain.getPosition(last);
    leg.chainPoints = Array.from({ length: chain.size }, (_unused, index) => chain.getPosition(index));
  }

  private interpolateFoot(start: Vec2, end: Vec2, t: number, side: -1 | 1): Vec2 {
    const eased = clamp(t, 0, 1);
    const base = lerp(start, end, eased);
    const lift = Math.sin(eased * Math.PI) * this.config.footLift;
    return add(base, vec(side * lift * 0.08, -lift));
  }

  private localToWorld(segment: SegmentState, local: Vec2): Vec2 {
    const forward = fromAngle(segment.angle);
    const normal = perpendicular(forward);
    return add(add(segment.position, scale(normal, local.x)), scale(forward, local.y));
  }

  private translateLeg(leg: LegState, delta: Vec2): void {
    leg.root = add(leg.root, delta);
    leg.knee = add(leg.knee, delta);
    leg.foot = add(leg.foot, delta);
    leg.defaultFoot = add(leg.defaultFoot, delta);
    leg.plantedFoot = add(leg.plantedFoot, delta);
    leg.targetFoot = add(leg.targetFoot, delta);
    leg.stepStartFoot = add(leg.stepStartFoot, delta);
    leg.chainPoints = leg.chainPoints.map((point) => add(point, delta));
    leg.stepping = false;
    leg.stepProgress = 0;
    leg.stepState = "idle";
  }

  private keepInBounds(point: Vec2): Vec2 {
    return {
      x: clamp(point.x, EDGE_PADDING, this.bounds.width - EDGE_PADDING),
      y: clamp(point.y, EDGE_PADDING, this.bounds.height - EDGE_PADDING),
    };
  }

  private snapshot(): CreatureSnapshot {
    const head = this.segments[0]?.position ?? vec();
    const legs = this.legs;
    return {
      config: { ...this.config },
      mode: this.mode,
      target: { ...this.target },
      head: { ...head },
      segments: this.segments.map((segment) => ({
        position: { ...segment.position },
        angle: segment.angle,
        velocity: { ...segment.velocity },
      })),
      legs: legs.map((leg) => ({
        ...leg,
        root: { ...leg.root },
        knee: { ...leg.knee },
        foot: { ...leg.foot },
        defaultFoot: { ...leg.defaultFoot },
        plantedFoot: { ...leg.plantedFoot },
        targetFoot: { ...leg.targetFoot },
        stepStartFoot: { ...leg.stepStartFoot },
        localRoot: { ...leg.localRoot },
        localDefaultFoot: { ...leg.localDefaultFoot },
        chainPoints: leg.chainPoints.map((point) => ({ ...point })),
      })),
      debugText: `${this.mode} | speed ${Math.round(this.config.speed)} | ${this.segments.length} segments | ${this.config.legPairs} pairs | leg ${Math.round(this.config.legLength)} | glow ${this.config.glow.toFixed(2)}`,
    };
  }
}
