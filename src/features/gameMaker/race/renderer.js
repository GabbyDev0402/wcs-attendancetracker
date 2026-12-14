import { Application, Sprite, Texture, Graphics } from "pixi.js";
import { carTexture } from "./paint";

// One renderer per mounted course. Keep the HTML controls and names independent of WebGL.
export async function createRaceRenderer(el, fail) {
  const app = new Application();
  await app.init({
    preference: "webgl",
    width: 1024,
    height: 1024,
    backgroundAlpha: 0,
    antialias: true,
    autoStart: false,
  });
  const canvas = app.canvas;
  canvas.setAttribute("aria-hidden", "true");
  canvas.addEventListener("webglcontextlost", fail);
  let dead = false;
  const cars = new Map();
  const dust = new Graphics();
  app.stage.addChild(dust);
  return {
    async sync(rows) {
      const textures = await Promise.all(rows.map((r) => carTexture("rear", r.vehicleId, r.paintId)));
      if (dead) return;
      const ids = new Set(rows.map((r) => r.studentId));
      for (const [id, sprite] of cars)
        if (!ids.has(id)) {
          sprite.destroy({ texture: true, textureSource: true });
          cars.delete(id);
        }
      rows.forEach((r, i) => {
        const id = r.studentId;
        let sprite = cars.get(id);
        if (sprite?.sourceCar === textures[i]) return;
        if (sprite) sprite.destroy({ texture: true, textureSource: true });
        sprite = new Sprite(Texture.from(textures[i], true));
        sprite.sourceCar = textures[i];
        sprite.anchor.set(0.5, 0.72);
        cars.set(id, sprite);
        app.stage.addChild(sprite);
      });
      if (!canvas.parentNode) el.appendChild(canvas);
    },
    draw(poses, t) {
      dust.clear();
      for (const { r, x, y, size, angle, moving, bob, boost } of poses) {
        const car = cars.get(r.studentId);
        if (!car) continue;
        const w = size * 1024,
          h = (w * car.texture.height) / car.texture.width;
        car.width = w;
        car.height = h;
        car.rotation = angle;
        car.position.set(x * 1024, y * 1024 + bob);
        car.zIndex = y * 1024;
        dust.ellipse(x * 1024, y * 1024 + 5, w * 0.47, h * 0.26).fill({ color: 0x13132a, alpha: 0.48 });
        if (moving) {
          for (let j = 0; j < 7; j++) {
            const a = (t / 550 + j / 7) % 1;
            dust
              .circle(
                x * 1024 - w * (0.32 + a * 0.65),
                y * 1024 + h * (0.1 + a * 0.4) + Math.sin(j * 8) * 5,
                w * (0.025 + a * 0.055),
              )
              .fill({ color: boost ? 0x55faff : 0xffdfa7, alpha: 0.75 * (1 - a) });
          }
        }
      }
      app.render();
    },
    destroy() {
      dead = true;
      canvas.removeEventListener("webglcontextlost", fail);
      app.destroy(true, { children: true, texture: true, textureSource: true });
    },
  };
}
