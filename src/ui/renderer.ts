import type { CreatureSnapshot, SegmentState } from "../engine/types";

export interface RenderOptions {
  debug: boolean;
  glow: number;
  showBackdrop: boolean;
}

export class CreatureRenderer {
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) {
      throw new Error("Canvas 2D context is unavailable.");
    }
    this.ctx = context;
  }

  resize(width: number, height: number, pixelRatio = window.devicePixelRatio || 1): void {
    const displayWidth = Math.max(1, Math.floor(width));
    const displayHeight = Math.max(1, Math.floor(height));
    this.canvas.style.width = `${displayWidth}px`;
    this.canvas.style.height = `${displayHeight}px`;
    this.canvas.width = Math.floor(displayWidth * pixelRatio);
    this.canvas.height = Math.floor(displayHeight * pixelRatio);
    this.ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  draw(snapshot: CreatureSnapshot, options: RenderOptions): void {
    const { width, height } = this.canvas.getBoundingClientRect();
    this.ctx.clearRect(0, 0, width, height);

    if (options.showBackdrop) {
      this.drawBackdrop(width, height);
    }

    this.ctx.save();
    this.drawLegs(snapshot, options.glow);
    this.drawSpine(snapshot.segments, options.glow);
    this.drawHead(snapshot, options.glow);

    if (options.debug) {
      this.drawDebug(snapshot);
    }

    this.ctx.restore();
  }

  private drawBackdrop(width: number, height: number): void {
    const gradient = this.ctx.createRadialGradient(width * 0.5, height * 0.5, 40, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
    gradient.addColorStop(0, "rgba(9, 30, 45, 0.34)");
    gradient.addColorStop(1, "rgba(0, 6, 12, 0.05)");
    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, width, height);
  }

  private drawLegs({ legs, segments }: CreatureSnapshot, glow: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(139, 219, 255, 0.72)";
    // Batch the glow and joints by gait phase instead of blurring every joint.
    for (const swinging of [false, true]) {
      const bones = new Path2D();
      const joints = new Path2D();
      for (const leg of legs) {
        if (leg.stepping !== swinging) continue;
        const hip = segments[leg.segmentIndex].position;
        bones.moveTo(hip.x, hip.y);
        for (const [index, point] of leg.chainPoints.entries()) {
          bones.lineTo(point.x, point.y);
          const radius = index === leg.chainPoints.length - 1 ? 1.55 : 1.1;
          joints.moveTo(point.x + radius, point.y);
          joints.arc(point.x, point.y, radius, 0, Math.PI * 2);
        }
      }
      ctx.shadowBlur = glow * 14;
      ctx.strokeStyle = swinging ? "rgba(218, 248, 255, 0.92)" : "rgba(184, 224, 247, 0.72)";
      ctx.lineWidth = swinging ? 1.5 : 1.25;
      ctx.stroke(bones);
      ctx.shadowBlur = 0;
      ctx.fillStyle = swinging ? "rgba(237, 253, 255, 0.96)" : "rgba(219, 242, 255, 0.75)";
      ctx.fill(joints);
    }
    ctx.restore();
  }

  private drawSpine(segments: SegmentState[], glow: number): void {
    if (segments.length < 2) {
      return;
    }

    this.ctx.save();
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
    this.ctx.shadowBlur = glow * 44;
    this.ctx.shadowColor = "rgba(116, 205, 255, 0.95)";
    this.ctx.strokeStyle = "rgba(220, 245, 255, 0.92)";
    this.ctx.lineWidth = 2.1;
    this.ctx.beginPath();
    this.ctx.moveTo(segments[0].position.x, segments[0].position.y);
    for (const segment of segments.slice(1)) {
      this.ctx.lineTo(segment.position.x, segment.position.y);
    }
    this.ctx.stroke();

    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      const radius = Math.max(3.2, 7.8 - index * 0.12);
      this.ctx.fillStyle = `rgba(10, 23, 34, ${0.58 + Math.min(0.28, index * 0.008)})`;
      this.ctx.strokeStyle = `rgba(226, 248, 255, ${0.96 - Math.min(0.28, index * 0.008)})`;
      this.ctx.lineWidth = 1.25;
      this.ctx.beginPath();
      this.ctx.ellipse(segment.position.x, segment.position.y, radius, radius * 0.72, segment.angle, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawHead(snapshot: CreatureSnapshot, glow: number): void {
    const [head, neck] = snapshot.segments;
    if (!head || !neck) {
      return;
    }

    const angle = Math.atan2(head.position.y - neck.position.y, head.position.x - neck.position.x);
    const bearing = Math.atan2(snapshot.target.y - head.position.y, snapshot.target.x - head.position.x);
    const steer = Math.sin(bearing - angle) * 0.32;
    const time = performance.now() / 1000;

    this.ctx.save();
    this.ctx.shadowBlur = glow * 42;
    this.ctx.shadowColor = "rgba(160, 228, 255, 0.95)";
    this.ctx.strokeStyle = "rgba(229, 249, 255, 0.92)";
    this.ctx.lineWidth = 1.2;

    for (const side of [-1, 1]) {
      const baseAngle = angle + side * 0.55;
      const sweep = side * Math.sin(time * 4 + side * 0.8) * 0.14;
      const tipAngle = baseAngle + steer + sweep;
      const tip = {
        x: head.position.x + Math.cos(tipAngle) * 42,
        y: head.position.y + Math.sin(tipAngle) * 42,
      };
      this.ctx.beginPath();
      this.ctx.moveTo(head.position.x + Math.cos(baseAngle) * 7, head.position.y + Math.sin(baseAngle) * 7);
      this.ctx.quadraticCurveTo(
        head.position.x + Math.cos(baseAngle + side * 0.25) * 25,
        head.position.y + Math.sin(baseAngle + side * 0.25) * 25,
        tip.x,
        tip.y,
      );
      this.ctx.stroke();
      this.ctx.beginPath();
      this.ctx.arc(tip.x, tip.y, 1.7, 0, Math.PI * 2);
      this.ctx.fillStyle = "rgba(237, 251, 255, 0.9)";
      this.ctx.fill();
    }

    this.ctx.restore();
  }

  private drawDebug(snapshot: CreatureSnapshot): void {
    this.ctx.save();
    this.ctx.shadowBlur = 0;
    this.ctx.strokeStyle = "rgba(101, 255, 216, 0.68)";
    this.ctx.fillStyle = "rgba(101, 255, 216, 0.82)";
    this.ctx.lineWidth = 1;

    this.ctx.beginPath();
    this.ctx.arc(snapshot.target.x, snapshot.target.y, 12, 0, Math.PI * 2);
    this.ctx.stroke();
    this.ctx.beginPath();
    this.ctx.moveTo(snapshot.target.x - 18, snapshot.target.y);
    this.ctx.lineTo(snapshot.target.x + 18, snapshot.target.y);
    this.ctx.moveTo(snapshot.target.x, snapshot.target.y - 18);
    this.ctx.lineTo(snapshot.target.x, snapshot.target.y + 18);
    this.ctx.stroke();

    for (const leg of snapshot.legs) {
      this.ctx.strokeStyle = "rgba(101, 255, 216, 0.22)";
      this.ctx.beginPath();
      for (let index = 0; index < leg.chainPoints.length; index += 1) {
        const point = leg.chainPoints[index];
        if (index === 0) {
          this.ctx.moveTo(point.x, point.y);
        } else {
          this.ctx.lineTo(point.x, point.y);
        }
      }
      this.ctx.stroke();

      this.ctx.fillStyle = "rgba(255, 211, 138, 0.78)";
      this.ctx.beginPath();
      this.ctx.arc(leg.defaultFoot.x, leg.defaultFoot.y, 2.2, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.fillStyle = "rgba(101, 255, 216, 0.82)";
      this.ctx.beginPath();
      this.ctx.arc(leg.plantedFoot.x, leg.plantedFoot.y, 2.4, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.beginPath();
      this.ctx.arc(leg.targetFoot.x, leg.targetFoot.y, 1.5, 0, Math.PI * 2);
      this.ctx.fill();
    }

    this.ctx.font = "12px Consolas, monospace";
    this.ctx.fillText(snapshot.debugText, 16, 24);
    this.ctx.restore();
  }
}
