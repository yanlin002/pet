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
  smoothstep,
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
  SegmentState,
} from "./types";

const EDGE_PADDING = 72;
const FOLLOW_GAP = 28;
const MAX_BEND = 0.32; // radians between adjacent segments

interface LegPairState {
  segmentIndex: number;
  left: LegState;
  right: LegState;
}

export const defaultConfig: CreatureConfig = {
  segmentCount: 31,
  segmentLength: 15,
  legPairs: 27,
  legLength: 42,
  speed: 245,
  damping: 0.88,
  turnResponsiveness: 4.3,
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
  private heading = 0;
  private gait = 0;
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
    // Keep fast steps and sharp turns stable on slower displays.
    const rate = Math.max(120, this.config.speed / (this.stride * 0.1));
    const steps = Math.ceil(safeDt * rate);
    for (let i = 0; i < steps; i++) this.advance(safeDt / steps);
    return this.snapshot();
  }

  private advance(safeDt: number): void {
    this.time += safeDt;

    const target = this.resolveBehaviorTarget(safeDt);
    const headPosition = this.advanceHead(target, safeDt);
    this.bodyChain.moveHeadTo(headPosition, MAX_BEND);
    this.syncSegmentsFromBodyChain();
    this.updateLegPairs(safeDt);
  }

  private get legs(): LegState[] {
    return this.legPairs.flatMap((pair) => [pair.left, pair.right]);
  }

  private rebuild(bounds: Bounds): void {
    const center = this.segments[0]?.position ?? vec(bounds.width * 0.52, bounds.height * 0.52);
    const oldSegments = this.segments;
    this.bodyChain = new IKChain2D();
    this.segments = [];

    for (let index = 0; index < this.config.segmentCount; index += 1) {
      // Resizing the pet should not teleport it or change the rest length of its spine.
      const angle = oldSegments[index]?.angle ?? oldSegments.at(-1)?.angle ?? Math.sin(index * 0.45) * 0.34;
      const position = index === 0
        ? center
        : sub(this.segments[index - 1].position, scale(fromAngle(angle), this.config.segmentLength));
      this.bodyChain.addNode(position);
      this.segments.push({
        position,
        angle: 0,
        velocity: vec(),
      });
    }

    if (!this.hasTarget) this.target = add(center, vec(160, 0));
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
    return { segmentIndex, left, right };
  }

  private createLeg(segmentIndex: number, side: -1 | 1, pairIndex: number): LegState {
    const bodyWidth = this.config.bodyWidth;
    const localRoot = vec(side * bodyWidth, this.config.segmentLength * 0.12);
    const localDefaultFoot = vec(side * (bodyWidth + this.config.legLength * 0.7), 0);
    const segment = this.segments[segmentIndex] ?? this.segments[0];
    const root = this.localToWorld(segment, localRoot);
    const foot = this.localToWorld(segment, localDefaultFoot);
    const chainPoints = this.legJoints(root, foot, side);

    return {
      side,
      segmentIndex,
      root,
      knee: chainPoints[1],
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
      stepState: "idle",
      chainPoints,
    };
  }

  private legJoints(root: Vec2, foot: Vec2, side: number): Vec2[] {
    // The first and last links are parallel. Together they form one side of
    // an isosceles triangle, so the three lengths stay at 30%, 50%, 20%.
    const span = sub(foot, root);
    const reach = this.config.legLength;
    const height = Math.sqrt(Math.max(0, reach * reach - length(span) ** 2));
    const outer = add(span, scale(perpendicular(normalize(span)), side * height));
    return [root, add(root, scale(outer, 0.3)), sub(foot, scale(outer, 0.2)), foot];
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

    const remaining = Math.max(0, targetDistance - (this.mode === "follow" ? FOLLOW_GAP : 0));
    if (remaining < 0.6) {
      this.velocity = vec();
      return head.position;
    }
    const bearing = Math.atan2(toTarget.y, toTarget.x);
    const delta = bearing - this.heading;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    const limit = this.config.turnResponsiveness * dt;
    this.heading += clamp(turn, -limit, limit);

    // Slow into tight bends and brake before reaching the cursor.
    const cruise = this.config.speed * (0.7 + 0.3 * Math.max(0, Math.cos(turn)));
    const desired = Math.min(cruise, remaining * 5);
    const response = this.mode === "idle" ? 1 - this.config.damping : 0.25;
    const speed = length(this.velocity) + (desired - length(this.velocity)) * (1 - (1 - response) ** (60 * dt));
    const travel = Math.min(remaining, speed * dt);
    const wave = this.config.bodyWave * Math.sin(this.gait * Math.PI) * clamp(remaining / 70, 0, 1);
    const next = this.keepInBounds(add(head.position, scale(fromAngle(this.heading + wave), travel)));
    this.velocity = scale(sub(next, head.position), 1 / dt);
    this.gait += distance(next, head.position) / this.stride;
    return next;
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

  private get stride(): number {
    return Math.max(1, Math.min(this.config.strideLength, this.config.legLength * 0.85));
  }

  private updateLegPairs(dt: number): void {
    const cadence = Math.max(this.config.gaitFrequency, length(this.velocity) / this.stride);
    const duration = Math.min(this.config.stepDuration, 0.41 / cadence);
    for (const { segmentIndex, left, right } of this.legPairs) {
      const segment = this.segments[segmentIndex];
      const delta = this.segments[segmentIndex - 1].angle - this.segments[segmentIndex + 1].angle;
      const bend = clamp(Math.sin(delta) * 2, -1, 1);
      const leftMotion = this.moveAnchor(left, segment, bend);
      const rightMotion = this.moveAnchor(right, segment, bend);

      const leftDue = this.stepDue(left);
      const rightDue = this.stepDue(right);
      // Give the more extended leg priority. If its partner is mid-swing,
      // transfer weight at the current foot position before lifting off.
      const leftReach = left.stepping ? 0 : distance(left.root, left.foot);
      const rightReach = right.stepping ? 0 : distance(right.root, right.foot);
      const extension = Math.max(leftReach, rightReach) / this.config.legLength;
      if (extension > 0.91) {
        const next = leftReach > rightReach ? left : right;
        const support = next === left ? right : left;
        if (support.stepping) this.land(support, this.withinReach(support, support.foot));
        this.startStep(next);
      } else if (!left.stepping && !right.stepping && (leftDue || rightDue)) {
        this.startStep(leftDue ? left : right);
      }
      const localSpeed = Math.max(length(leftMotion), length(rightMotion)) / dt;
      const swingTime = Math.min(duration, 0.41 * this.stride / Math.max(1, localSpeed));
      this.advanceLeg(left, leftMotion, dt, swingTime);
      this.advanceLeg(right, rightMotion, dt, swingTime);
    }
  }

  private moveAnchor(leg: LegState, segment: SegmentState, bend: number): Vec2 {
    leg.root = this.localToWorld(segment, leg.localRoot);
    const previous = leg.defaultFoot;
    // Tuck the inner legs towards the body to leave room at the centre of a bend.
    const tuck = Math.max(0, leg.side * bend) * this.config.legLength * 0.22;
    leg.defaultFoot = this.localToWorld(segment, vec(leg.localDefaultFoot.x - leg.side * tuck, 0));
    return sub(leg.defaultFoot, previous);
  }

  private stepDue(leg: LegState): boolean {
    const phase = (this.gait + leg.phaseOffset) % 1;
    const due = phase < leg.lastPhase;
    leg.lastPhase = phase;
    const error = distance(leg.plantedFoot, leg.defaultFoot);
    return (due && error > 2) || error > Math.min(this.config.stepTriggerDistance, this.stride * 0.65);
  }

  private startStep(leg: LegState): void {
    leg.stepState = leg.side < 0 ? "left" : "right";
    leg.stepping = true;
    leg.stepStartFoot = leg.plantedFoot;
    leg.stepProgress = 0;
  }

  private land(leg: LegState, point: Vec2): void {
    leg.plantedFoot = point;
    leg.targetFoot = point;
    leg.stepping = false;
    leg.stepState = "idle";
    leg.stepProgress = 0;
  }

  private withinReach(leg: LegState, point: Vec2): Vec2 {
    const span = sub(point, leg.root);
    const reach = this.config.legLength * 0.87;
    return length(span) > reach ? add(leg.root, scale(normalize(span), reach)) : point;
  }

  private advanceLeg(leg: LegState, motion: Vec2, dt: number, duration: number): void {
    let foot = leg.plantedFoot;
    if (leg.stepping) {
      const t = Math.min(1, leg.stepProgress + Math.min(0.5, dt / duration));
      leg.stepProgress = t;
      const outward = normalize(sub(leg.defaultFoot, leg.root));
      // Lead with the local velocity rather than the head's speed. The outside
      // of a bend travels farther in the same time than the inside.
      const lead = Math.min(this.stride * 0.45, length(motion) / dt * duration * (1.6 - t));
      const predicted = add(leg.defaultFoot, scale(normalize(motion), lead));
      const swing = lerp(leg.stepStartFoot, predicted, smoothstep(t));
      const lift = Math.min(this.config.footLift * 0.55, this.stride * 0.18);
      foot = sub(swing, scale(outward, Math.sin(Math.PI * t) * lift));
      foot = this.withinReach(leg, foot);
      leg.targetFoot = predicted;
      if (t === 1) this.land(leg, foot);
    }
    leg.foot = foot;
    leg.chainPoints = this.legJoints(leg.root, foot, leg.side);
    leg.knee = leg.chainPoints[1];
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
    this.land(leg, leg.foot);
    leg.stepStartFoot = add(leg.stepStartFoot, delta);
    leg.chainPoints = leg.chainPoints.map((point) => add(point, delta));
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
