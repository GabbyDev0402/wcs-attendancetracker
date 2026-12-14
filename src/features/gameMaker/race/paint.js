import { paints } from "./race.js";

const sheets = new Map();
const cache = new Map();
// Each atlas uses a different camera angle and cell margins.
const frames = {
  front: [
    [55, 90, 424, 240],
    [603, 54, 443, 302],
    [49, 445, 442, 238],
    [601, 414, 433, 281],
    [38, 775, 459, 250],
    [580, 765, 474, 272],
    [52, 1115, 440, 307],
    [595, 1105, 442, 298],
  ],
  rear: [
    [154, 72, 382, 223],
    [743, 9, 405, 309],
    [134, 362, 401, 235],
    [739, 340, 410, 278],
    [107, 665, 431, 232],
    [742, 665, 390, 235],
    [137, 933, 401, 317],
    [750, 941, 387, 313],
  ],
};
function atlas(view) {
  if (!sheets.has(view)) {
    const img = new Image();
    img.src = "/turbo/" + view + ".webp";
    sheets.set(
      view,
      img.decode().then(() => img),
    );
  }
  return sheets.get(view);
}
// Repaint only red bodywork, preserving highlights, white stripes and gold hubs.
export function carTexture(view, vehicle, paint) {
  const key = [view, vehicle, paint].join("/");
  if (cache.has(key)) return cache.get(key);
  const pending = atlas(view).then((img) => {
    const [x, y, w, h] = frames[view][vehicle];
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
    if (paint) {
      const rgb = paints[paint].match(/[a-f0-9]{2}/gi).map((v) => parseInt(v, 16) / 255);
      const frame = ctx.getImageData(0, 0, w, h),
        data = frame.data;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2];
        if (r < 35 || r < g * 1.6 || r < b * 1.25 || !data[i + 3]) continue;
        const base = Math.min(g, b);
        for (let j = 0; j < 3; j++) data[i + j] = base + (r - base) * rgb[j];
      }
      ctx.putImageData(frame, 0, 0);
    }
    return canvas;
  });
  if (cache.size >= 48) cache.delete(cache.keys().next().value);
  cache.set(key, pending);
  return pending;
}
