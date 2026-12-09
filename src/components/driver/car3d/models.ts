/**
 * Realistic vehicle models (third-party, CC BY 4.0: see THIRD_PARTY_NOTICES.md,
 * "Vehicle models"). Each body style maps to one GLB in /models/vehicles,
 * loaded once and cloned per use. The body paint is recoloured to the driver's
 * vehicle colour, and the model is scaled to the vehicle's real size.
 *
 * Output axes match build.ts: x along the length (front is +x), y up with the
 * wheels on y = 0, z across; centred on x and z.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { BodyStyle, CarSpec } from "./spec";

interface ModelInfo {
  file: string;
  hint?: PaintHint;
  /** Rotation that turns the file's front to +x. */
  yaw: number;
  /** Material whose texture holds the body paint. */
  paint: RegExp;
}

const CAR = (file: string): ModelInfo => ({ file, yaw: Math.PI / 2, paint: /^body/i });
const MODELS: Record<string, ModelInfo> = {
  hatchback: CAR("hatchback"),
  compact: CAR("compact"),
  sedan: CAR("sedan"),
  suv: CAR("suv"),
  muv: CAR("minivan"),
  // Until a generic motorcycle is added, every two-wheeler uses the scooter.
  // The scooter keeps its factory two-tone: its photo texture doesn't repaint cleanly.
  scooter: { file: "scooter", yaw: -Math.PI / 2, paint: /^$/ },
};

export function modelFor(spec: Pick<CarSpec, "style" | "length">): ModelInfo {
  const style: BodyStyle = spec.style;
  if (style === "hatchback" && spec.length < 3.75) return MODELS.compact;
  if (style === "motorcycle") return MODELS.scooter;
  return MODELS[style];
}

const loader = new GLTFLoader();
const templates = new Map<string, Promise<THREE.Object3D>>();

function template(info: ModelInfo): Promise<THREE.Object3D> {
  let p = templates.get(info.file);
  if (!p) {
    p = loader.loadAsync(`/models/vehicles/${info.file}.glb`).then((g) => g.scene);
    p.catch(() => templates.delete(info.file));
    templates.set(info.file, p);
  }
  return p;
}

// ---- Paint ----------------------------------------------------------------

function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, max ? d / max : 0, max / 255];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface PaintHint {
  /** Hue of the factory paint in degrees, when it is not the most saturated colour. */
  hue?: number;
  /** Least saturation that still counts as paint. */
  minSat?: number;
  /** Saturation range over which a pixel fades from untouched to fully repainted. */
  spread?: number;
}

/**
 * Repaint the body to `target`, keeping the texture's shading. The factory
 * paint is found as the dominant saturated hue (or from the hint); for a grey
 * or black factory paint, as the most common mid-dark brightness. Trims,
 * tyres, chrome and lights are a different hue or brightness, so they stay.
 */
export function repaintPixels(px: Uint8ClampedArray, target: [number, number, number], hint: PaintHint = {}): void {
  const n = px.length / 4;
  const hs = new Float32Array(n);
  const ss = new Float32Array(n);
  const vs = new Float32Array(n);
  const bins = new Array(36).fill(0);
  let saturated = 0;
  for (let i = 0; i < n; i++) {
    const [h, s, v] = hsv(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    hs[i] = h; ss[i] = s; vs[i] = v;
    if (s > 0.35 && v > 0.2) { bins[Math.floor(h / 10) % 36] += 1; saturated++; }
  }
  const [tr, tg, tb] = target;
  const paint = (i: number, w: number, shade: number) => {
    const o = i * 4;
    const k = Math.min(1.3, shade);
    px[o] = px[o] * (1 - w) + Math.min(255, tr * k) * w;
    px[o + 1] = px[o + 1] * (1 - w) + Math.min(255, tg * k) * w;
    px[o + 2] = px[o + 2] * (1 - w) + Math.min(255, tb * k) * w;
  };

  if (hint.hue !== undefined || saturated > n * 0.03) {
    const h0 = hint.hue ?? bins.indexOf(Math.max(...bins)) * 10 + 5;
    const minSat = hint.minSat ?? 0.18;
    const dist = (h: number) => Math.min(Math.abs(h - h0), 360 - Math.abs(h - h0));
    const vals: number[] = [];
    for (let i = 0; i < n; i++) if (dist(hs[i]) < 30 && ss[i] > minSat + 0.05) vals.push(vs[i]);
    if (vals.length < 50) return;
    vals.sort((a, b) => a - b);
    const ref = vals[Math.floor(vals.length * 0.9)] || 1;
    for (let i = 0; i < n; i++) {
      const w = smooth(minSat, minSat + (hint.spread ?? 0.2), ss[i]) * (1 - smooth(25, 45, dist(hs[i])));
      if (w > 0) paint(i, w, vs[i] / ref);
    }
    return;
  }

  // Grey or black paint: the most common brightness among mid-dark, unsaturated pixels.
  const lum = new Array(64).fill(0);
  for (let i = 0; i < n; i++) if (ss[i] < 0.15 && vs[i] > 0.1 && vs[i] < 0.75) lum[Math.floor(vs[i] * 64)] += 1;
  const l0 = (lum.indexOf(Math.max(...lum)) + 0.5) / 64;
  for (let i = 0; i < n; i++) {
    const r = vs[i] / l0;
    const w = (1 - smooth(0.15, 0.3, ss[i])) * smooth(0.55, 0.8, r) * (1 - smooth(1.8, 2.6, r));
    if (w > 0) paint(i, w, r * 0.85);
  }
}

const painted = new Map<string, THREE.Texture>();

function repaint(map: THREE.Texture, key: string, paint: string, hint?: PaintHint): THREE.Texture {
  const hit = painted.get(key);
  if (hit) return hit;
  const img = map.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return map;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const c = new THREE.Color(paint);
  c.convertLinearToSRGB();
  repaintPixels(data.data, [c.r * 255, c.g * 255, c.b * 255], hint);
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = map.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = map.wrapS;
  tex.wrapT = map.wrapT;
  tex.anisotropy = 4;
  painted.set(key, tex);
  return tex;
}

// ---- Instances ------------------------------------------------------------

/** A positioned, painted copy of the model for this vehicle. Shared resources are flagged keep. */
export async function loadCar(spec: CarSpec): Promise<THREE.Group> {
  const info = modelFor(spec);
  const src = await template(info);
  const model = src.clone(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((m) => {
      const std = m as THREE.MeshStandardMaterial;
      if (!info.paint.test(std.name || "") || !std.map) return m;
      const copy = std.clone();
      copy.map = repaint(std.map, `${info.file}:${std.name}:${spec.paint}`, spec.paint, info.hint);
      copy.envMapIntensity = 1.1;
      return copy;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0];
  });

  const turned = new THREE.Group();
  turned.rotation.y = info.yaw;
  turned.add(model);
  const outer = new THREE.Group();
  outer.add(turned);
  outer.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(outer);
  const size = box.getSize(new THREE.Vector3());
  // Scale to the vehicle's real length, width and height.
  const sx = spec.length / size.x;
  const sy = spec.height / size.y;
  const sz = spec.width / size.z;
  turned.scale.set(1, 1, 1);
  const inner = new THREE.Group();
  inner.add(turned);
  inner.scale.set(sx, sy, sz);
  const centre = box.getCenter(new THREE.Vector3());
  turned.position.set(-centre.x, -box.min.y, -centre.z);
  const car = new THREE.Group();
  car.add(inner);
  car.name = `car:${spec.key}`;
  car.userData.keep = true;
  return car;
}
