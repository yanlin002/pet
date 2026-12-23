import { fromAngle, add, distance, normalize, scale, sub, type Vec2 } from "./vector";

interface IKNode {
  position: Vec2;
  length: number;
}

export class IKChain2D {
  private readonly nodes: IKNode[] = [];

  addNode(position: Vec2): void {
    const node: IKNode = {
      position: { ...position },
      length: 0,
    };

    const previous = this.nodes.at(-1);
    if (previous) {
      previous.length = distance(previous.position, position);
    }

    this.nodes.push(node);
  }

  get size(): number {
    return this.nodes.length;
  }

  getPosition(index: number): Vec2 {
    return { ...(this.nodes[index]?.position ?? { x: 0, y: 0 }) };
  }

  setPosition(index: number, position: Vec2): void {
    const node = this.nodes[index];
    if (node) {
      node.position = { ...position };
    }
  }

  translate(delta: Vec2): void {
    for (const node of this.nodes) {
      node.position = add(node.position, delta);
    }
  }

  moveHeadTo(targetPosition: Vec2, maxBend = Math.PI): void {
    this.computeMoveHeadTo(targetPosition, maxBend);
  }

  moveTailTo(targetPosition: Vec2): void {
    this.computeMoveTailTo(targetPosition);
  }

  pointTailTo(headPosition: Vec2, tailPosition: Vec2): void {
    this.solveBetween(headPosition, tailPosition, "tail");
  }

  pointHeadTo(headPosition: Vec2, tailPosition: Vec2): void {
    this.solveBetween(headPosition, tailPosition, "head");
  }

  private solveBetween(headPosition: Vec2, tailPosition: Vec2, anchoredEnd: "head" | "tail"): void {
    if (this.nodes.length <= 1) {
      return;
    }

    const totalLength = this.totalLength();
    const span = sub(tailPosition, headPosition);
    const spanLength = distance(headPosition, tailPosition);

    if (spanLength > totalLength) {
      const direction = normalize(span);
      let len = 0;
      for (let index = 0; index < this.nodes.length; index += 1) {
        this.nodes[index].position = add(headPosition, scale(direction, len));
        len += this.nodes[index].length;
      }
      return;
    }

    const maxLoops = 32;
    const tolerance = 0.001;
    let loop = 0;
    let difference = Number.POSITIVE_INFINITY;

    while (difference > tolerance && loop < maxLoops) {
      this.computeMoveTailTo(tailPosition);
      this.computeMoveHeadTo(headPosition);
      difference =
        anchoredEnd === "tail"
          ? distance(this.nodes.at(-1)?.position ?? tailPosition, tailPosition)
          : distance(this.nodes[0].position, headPosition);
      loop += 1;
    }
  }

  private totalLength(): number {
    return this.nodes.reduce((sum, node) => sum + node.length, 0);
  }

  private computeMoveHeadTo(targetPosition: Vec2, maxBend = Math.PI): void {
    if (this.nodes.length === 0) {
      return;
    }

    this.nodes[0].position = { ...targetPosition };

    for (let index = 1; index < this.nodes.length; index += 1) {
      const current = this.nodes[index];
      const previous = this.nodes[index - 1];
      const offset = sub(current.position, previous.position);
      let angle = Math.atan2(offset.y, offset.x);
      if (index > 1 && maxBend < Math.PI) {
        const prior = sub(previous.position, this.nodes[index - 2].position);
        const axis = Math.atan2(prior.y, prior.x);
        const delta = angle - axis;
        const bend = Math.atan2(Math.sin(delta), Math.cos(delta));
        angle = axis + Math.max(-maxBend, Math.min(maxBend, bend));
      }
      current.position = add(previous.position, scale(fromAngle(angle), previous.length));
    }
  }

  private computeMoveTailTo(targetPosition: Vec2): void {
    if (this.nodes.length === 0) {
      return;
    }

    this.nodes[this.nodes.length - 1].position = { ...targetPosition };

    for (let index = this.nodes.length - 2; index >= 0; index -= 1) {
      const current = this.nodes[index];
      const next = this.nodes[index + 1];
      const segmentDistance = distance(next.position, current.position);

      if (segmentDistance < 0.0001) {
        break;
      }

      current.position = add(
        next.position,
        scale(sub(current.position, next.position), current.length / segmentDistance),
      );
    }
  }
}
