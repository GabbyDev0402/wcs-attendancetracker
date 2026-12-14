import { useEffect, useRef, useState } from "react";
import { position } from "./race";
import { carTexture } from "./paint";
import { Crosshair, Map as MapIcon } from "lucide-react";

export function Car({ r, view = "front" }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    carTexture(view, r.vehicleId, r.paintId)
      .then((src) => {
        if (!active) return;
        const target = ref.current;
        target.width = src.width;
        target.height = src.height;
        target.getContext("2d").drawImage(src, 0, 0);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [r.vehicleId, r.paintId, view]);
  return failed ? <span>🏎️</span> : <canvas aria-hidden ref={ref} />;
}

export default function Track({ rows, uid, s, locked, finish }) {
  const [follow, setFollow] = useState(!!uid);
  const [ready, setReady] = useState(false);
  const pixi = useRef(null),
    layer = useRef(null),
    model = useRef(null);
  const mine = rows.find((r) => r.studentId === uid);
  const wide = rows.length > 12;
  const focus = follow && mine && wide;
  const visible = focus ? rows.slice(Math.max(0, rows.indexOf(mine) - 3), rows.indexOf(mine) + 4) : rows;
  const volcano = s.modeSettings.trackId === "volcano";
  const labelNodes = useRef(new Map());

  useEffect(() => {
    let stopped = false;
    function fail() {
      if (stopped) return;
      pixi.current?.destroy();
      pixi.current = null;
      setReady(false);
    }
    if (navigator.deviceMemory <= 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    import("./renderer")
      .then(async ({ createRaceRenderer }) => {
        if (stopped) return;
        const engine = await createRaceRenderer(layer.current, fail);
        if (stopped) {
          engine.destroy();
          return;
        }
        pixi.current = engine;
      })
      .catch(fail);
    return () => {
      stopped = true;
      pixi.current?.destroy();
      pixi.current = null;
    };
  }, []);

  // Only update targets when standings or camera change. A remount snaps to
  // the current score, including when a player reconnects after a reveal.
  useEffect(() => {
    const now = performance.now(),
      old = model.current;
    const previous = new Map(old?.cars.map((c) => [c.r.studentId, c]) ?? []);
    const signature = visible.map((r) => [r.studentId, r.vehicleId, r.paintId].join(":")).join("/");
    const cars = visible.map((r, i) => {
      const prior = previous.get(r.studentId);
      const local = r.distance || 0;
      const target = position(i, visible.length, local, volcano);
      if (finish && i === 0) Object.assign(target, { x: 0.886, y: volcano ? 0.279 : 0.245, size: 0.12, angle: 0 });
      const changed = prior && (prior.target.x !== target.x || prior.target.y !== target.y);
      return {
        r,
        target,
        from: changed ? prior.current : (prior?.from ?? target),
        current: prior?.current ?? target,
        start: changed ? now : (prior?.start ?? -5000),
      };
    });
    model.current = { cars, signature, uid, locked, finish };
  }, [visible, focus, volcano, uid, locked, finish]);

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame,
      last = -100,
      signature = "",
      active = true;
    function draw(now) {
      frame = requestAnimationFrame(draw);
      const animating = model.current.cars.some((c) => now - c.start < 1750) || model.current.locked;
      if (document.hidden || now - last < (animating ? (model.current.cars.length > 20 ? 32 : 16) : 100)) return;
      last = now;
      const state = model.current;
      const engine = pixi.current;
      if (engine && signature !== state.signature) {
        signature = state.signature;
        engine
          .sync(state.cars.map((c) => c.r))
          .then(() => {
            if (active && pixi.current === engine) setReady(true);
          })
          .catch(() => {
            if (active) {
              engine.destroy();
              pixi.current = null;
              setReady(false);
            }
          });
      }
      const poses = state.cars.map((c, i) => {
        const { r, from, target } = c;
        const u = motion.matches ? 1 : Math.max(0, Math.min(1, (now - c.start) / 1750));
        const p = u * u * (3 - 2 * u);
        const mix = (k) => from[k] + (target[k] - from[k]) * p;
        const x = mix("x"),
          y = mix("y") + Math.sin(p * Math.PI) * 0.032 * (i % 2 ? 1 : -1),
          size = mix("size"),
          angle = mix("angle");
        const moving = u < 1 || (state.locked && r.studentId === state.uid);
        const bob = motion.matches ? 0 : Math.sin(now / (moving ? 43 : 330) + i) * 1.5;
        c.current = { x, y, size, angle };
        const node = labelNodes.current.get(r.studentId);
        if (node) {
          node.style.left = x * 100 + "%";
          node.style.top = y * 100 + "%";
          node.style.width = size * 100 + "%";
          node.style.zIndex = r.studentId === state.uid ? 80 : String(2 + Math.round(y * 50));
          node.style.setProperty("--heading", angle + "rad");
          node.style.setProperty("--bob", bob + "px");
        }
        return { r, x, y, size, angle, bob, moving: moving && !motion.matches, boost: r.streak >= 3 };
      });
      if (engine && signature) engine.draw(poses, now);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div
      className={"tt-track " + (visible.length > 4 ? "tt-pack" : "")}
      style={{ backgroundImage: "url(/turbo/" + (volcano ? "volcano" : "island") + ".webp)" }}
    >
      <div ref={layer} className="tt-engine" />
      {finish && <div className="tt-line" style={{ top: volcano ? "29%" : "26%" }} />}
      {visible.map((r, i) => (
        <div
          className={"tt-racer " + (uid === r.studentId ? "tt-you" : "")}
          key={r.studentId}
          ref={(node) => {
            if (node) labelNodes.current.set(r.studentId, node);
            else labelNodes.current.delete(r.studentId);
          }}
        >
          {!ready && <Car r={r} view="rear" />}
          {(uid === r.studentId || visible.length <= 8 || (!uid && i < 3)) && (
            <b className={visible.length > 4 && i % 2 === 1 && uid !== r.studentId ? "tt-side" : ""}>
              {uid === r.studentId ? "YOU" : r.displayName.split(" (")[0].slice(0, 13)}
            </b>
          )}
        </div>
      ))}
      {wide && uid && (
        <button className="tt-camera tt-btn" onClick={() => setFollow((v) => !v)}>
          {focus ? <MapIcon /> : <Crosshair />}
          {focus ? "Entire race" : "Follow my car"}
        </button>
      )}
      <div className="tt-progress" aria-label="Race progress">
        {rows.map((r) => (
          <span
            key={r.studentId}
            title={r.displayName}
            className={uid === r.studentId ? "mine" : ""}
            style={{ left: (r.distance || 0) * 100 + "%" }}
          />
        ))}
      </div>
    </div>
  );
}
