import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

// Load the same TS modules as the renderer without starting a web server.
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const { CentipedeEngine, defaultConfig } = await vite.ssrLoadModule("/src/engine/creature.ts")
  .finally(() => vite.close());

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function checkPose({ legs, segments, config }) {
  for (let i = 1; i < segments.length; i++) {
    const a = segments[i - 1];
    const b = segments[i];
    assert.ok(Math.abs(distance(a.position, b.position) - config.segmentLength) < 1e-6);
    assert.ok(Math.cos(a.angle - b.angle) >= Math.cos(0.32) - 1e-6, "spine folded");
  }
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (i % 2 === 0) assert.ok(!leg.stepping || !legs[i + 1].stepping, "pair lost support");
    const [root, knee, ankle, foot] = leg.chainPoints;
    const reach = distance(root, knee) + distance(knee, ankle) + distance(ankle, foot);
    assert.ok(Math.abs(reach - config.legLength) < 1e-6, "leg stretched");
  }
}

for (const fps of [30, 60, 120]) {
  test(`follows, reverses and settles near a corner at ${fps} fps`, () => {
    const engine = new CentipedeEngine();
    engine.setMode("follow");
    let frame;
    for (const [x, y] of [[840, 333], [100, 333], [830, 520], [0, 0]]) {
      engine.setTarget({ x, y });
      for (let i = 0; i < fps * 6; i++) {
        const previous = frame;
        frame = engine.update(1 / fps);
        checkPose(frame);
        // At simulation frequency we observe both liftoff and touchdown.
        if (fps === 120 && previous) {
          frame.legs.forEach((leg, j) => {
            const old = previous.legs[j];
            if (!old.stepping && !leg.stepping) assert.equal(distance(leg.foot, old.foot), 0);
          });
        }
      }
      const gap = distance(frame.head, frame.target);
      assert.ok(gap >= 28 && gap < 29);
      assert.ok(frame.legs.every((leg) => !leg.stepping));
      assert.deepEqual(engine.update(1 / fps).head, frame.head);
    }
  });
}

test("both sides participate in a staggered gait", () => {
  const engine = new CentipedeEngine();
  engine.setBounds({ width: 1800, height: 700 });
  engine.setMode("follow");
  engine.setTarget({ x: 1600, y: 330 });
  const firstLift = new Map();
  for (let i = 0; i < 120; i++) {
    engine.update(1 / 120).legs.forEach((leg, j) => {
      if (leg.stepping && !firstLift.has(j)) firstLift.set(j, i);
    });
  }
  assert.equal(firstLift.size, defaultConfig.legPairs * 2);
  assert.ok(new Set(firstLift.values()).size >= 6, "legs lifted in sync");
});

test("changing proportions at rest preserves position and target", () => {
  const engine = new CentipedeEngine();
  engine.setMode("follow");
  engine.setTarget({ x: 800, y: 420 });
  for (let i = 0; i < 90; i++) engine.update(1 / 30);
  const before = engine.update(1 / 30);
  engine.updateConfig({ segmentCount: 48, legLength: 12, legPairs: 36 });
  const after = engine.update(1 / 30);
  assert.deepEqual(after.target, before.target);
  assert.deepEqual(after.head, before.head);
  checkPose(after);
});

test("rapid turns at maximum speed preserve leg lengths at both slider limits", () => {
  for (const legLength of [12, 120]) {
    const engine = new CentipedeEngine({ ...defaultConfig, legLength, speed: 360 });
    engine.setMode("follow");
    for (const [x, y] of [[880, 300], [200, 300], [620, 90], [230, 540], [820, 100]]) {
      engine.setTarget({ x, y });
      for (let i = 0; i < 50; i++) checkPose(engine.update(1 / 60));
    }
  }
});
