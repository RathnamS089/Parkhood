/**
 * Small three.js stage for the vehicle previews: one live viewer per
 * mounted preview, plus one shared offscreen renderer that turns specs into
 * cached thumbnail images so lists never hold more than one WebGL context.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildCar, disposeTree } from "./build";
import { loadCar } from "./models";
import type { CarSpec } from "./spec";

/** The realistic model for this vehicle, or the drawn one if it can't load. */
async function makeCar(spec: CarSpec): Promise<THREE.Group> {
  try {
    return await loadCar(spec);
  } catch {
    return buildCar(spec);
  }
}

export interface FitStage {
  /** Metres. Bay the car parks in, and the gate it passes through. */
  bay: { length: number; width: number; height: number | null };
  gate: { width: number; height: number | null };
  fits: boolean;
}

let hasWebgl: boolean | null = null;
/** Checked once per page: browsers cap live WebGL contexts at about 16. */
export function webglAvailable(): boolean {
  if (hasWebgl !== null) return hasWebgl;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    hasWebgl = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    hasWebgl = false;
  }
  return hasWebgl;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function lights(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight("#ffffff", "#c9d3cc", 0.6));
  const sun = new THREE.DirectionalLight("#ffffff", 1.6);
  sun.position.set(4, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 6;
  const cam = sun.shadow.camera;
  cam.left = -6; cam.right = 6; cam.top = 6; cam.bottom = -6; cam.near = 0.5; cam.far = 25;
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

function line(points: [number, number, number][], color: string, dashed = false): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
  const mat = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.18, gapSize: 0.12 }) : new THREE.LineBasicMaterial({ color });
  const l = new THREE.Line(geo, mat);
  if (dashed) l.computeLineDistances();
  return l;
}

/** Bay floor, painted lines, gate posts and any height limit, centred on the origin. */
export function buildBay(stage: FitStage, theme: { ok: string; bad: string; floor: string }): THREE.Group {
  const g = new THREE.Group();
  const { length: L, width: W } = stage.bay;
  const tone = stage.fits ? theme.ok : theme.bad;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(L, W), new THREE.MeshStandardMaterial({ color: theme.floor, roughness: 0.95, transparent: true, opacity: 0.85 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  floor.receiveShadow = true;
  g.add(floor);
  // Painted bay lines as thin slabs so they read at any zoom.
  const paint = new THREE.MeshBasicMaterial({ color: tone });
  for (const s of [1, -1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(L, 0.006, 0.06), paint);
    side.position.set(0, 0.004, s * (W / 2));
    g.add(side);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.006, W + 0.06), paint);
  back.position.set(L / 2, 0.004, 0);
  g.add(back);
  // Wheel stop at the back of the bay.
  const stop = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, W * 0.5), new THREE.MeshStandardMaterial({ color: "#e8c547", roughness: 0.7 }));
  stop.position.set(L / 2 - 0.25, 0.05, 0);
  stop.castShadow = true;
  g.add(stop);

  // Gate at the entry edge (-x), posts standing at the gate width.
  const gx = -L / 2 - 0.4;
  const postH = stage.gate.height ?? 2.4;
  const postMat = new THREE.MeshStandardMaterial({ color: "#3d4650", metalness: 0.3, roughness: 0.5 });
  for (const s of [1, -1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, postH, 0.12), postMat);
    post.position.set(gx, postH / 2, s * (stage.gate.width / 2 + 0.06));
    post.castShadow = true;
    g.add(post);
  }
  if (stage.gate.height) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, stage.gate.width + 0.24), postMat);
    beam.position.set(gx, stage.gate.height + 0.05, 0);
    g.add(beam);
  }
  g.add(line([[gx, 0.01, -stage.gate.width / 2], [gx, 0.01, stage.gate.width / 2]], tone, true));

  if (stage.bay.height) {
    const h = stage.bay.height;
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(L, W), new THREE.MeshBasicMaterial({ color: tone, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = h;
    g.add(roof);
    g.add(line([[-L / 2, h, -W / 2], [L / 2, h, -W / 2], [L / 2, h, W / 2], [-L / 2, h, W / 2], [-L / 2, h, -W / 2]], tone, true));
  }
  return g;
}

function frame(camera: THREE.PerspectiveCamera, controls: OrbitControls | null, size: number, height: number, aspect: number) {
  const fov = (camera.fov * Math.PI) / 180;
  const dist = (size * 0.62) / Math.tan(fov / 2) / Math.min(1, aspect * 0.9);
  const dir = new THREE.Vector3(1, 0.5, 1.15).normalize();
  const target = new THREE.Vector3(0, height * 0.38, 0);
  camera.position.copy(target).addScaledVector(dir, dist);
  camera.near = 0.05;
  camera.far = dist * 6;
  camera.updateProjectionMatrix();
  if (controls) {
    controls.target.copy(target);
    controls.minDistance = dist * 0.45;
    controls.maxDistance = dist * 1.8;
    controls.update();
  } else {
    camera.lookAt(target);
  }
}

export interface ViewerOptions {
  spec: CarSpec;
  stage?: FitStage | null;
  autoRotate?: boolean;
  theme?: { ok: string; bad: string; floor: string };
}

export interface Viewer {
  update(o: ViewerOptions): void;
  dispose(): void;
}

const DEFAULT_THEME = { ok: "#12b886", bad: "#e0484f", floor: "#dfe4e0" };

/** A live, orbitable preview inside `host`. Pauses when scrolled away. */
export function mountViewer(host: HTMLElement, initial: ViewerOptions): Viewer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.touchAction = "pan-y";
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  lights(scene, renderer);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.autoRotateSpeed = 1.4;

  let car: THREE.Group | null = null;
  let bay: THREE.Group | null = null;
  let opts = initial;
  let visible = true;
  let raf = 0;
  let framedKey = "";
  let disposed = false;

  let token = 0;
  async function build() {
    const mine = ++token;
    const next = await makeCar(opts.spec);
    if (mine !== token || disposed) { disposeTree(next); return; }
    if (car) { scene.remove(car); disposeTree(car); }
    if (bay) { scene.remove(bay); disposeTree(bay); bay = null; }
    car = next;
    scene.add(car);
    if (opts.stage) {
      bay = buildBay(opts.stage, opts.theme ?? DEFAULT_THEME);
      // Park the car with its nose a little short of the wheel stop.
      car.position.x = opts.stage.bay.length / 2 - opts.spec.length / 2 - 0.3;
      scene.add(bay);
    } else {
      car.position.x = 0;
    }
    controls.autoRotate = !!opts.autoRotate && !reducedMotion();
    const size = opts.stage ? Math.max(opts.stage.bay.length + 1, opts.stage.bay.width) : Math.max(opts.spec.length, opts.spec.width * 1.6);
    const height = opts.stage ? Math.max(opts.spec.height, opts.stage.bay.height ?? 0) : opts.spec.height;
    const key = `${size.toFixed(2)}:${height.toFixed(2)}`;
    if (key !== framedKey) {
      framedKey = key;
      frame(camera, controls, size, height, host.clientWidth / Math.max(1, host.clientHeight));
    }
  }

  function resize() {
    const w = host.clientWidth || 300;
    const h = host.clientHeight || 200;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function loop() {
    raf = 0;
    if (!visible) return;
    controls.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }

  const ro = new ResizeObserver(() => { resize(); if (!raf) renderer.render(scene, camera); });
  ro.observe(host);
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(loop);
  });
  io.observe(host);

  resize();
  void build();
  raf = requestAnimationFrame(loop);

  return {
    update(o) {
      opts = o;
      void build();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      disposeTree(scene);
      scene.environment?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

// ---- Thumbnails -----------------------------------------------------------

let shared: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;
const cache = new Map<string, Promise<string | null>>();

/** A cached PNG data URL of the car in a three-quarter view. Null if WebGL is unavailable. */
export function carSnapshot(spec: CarSpec, w = 360, h = 220): Promise<string | null> {
  const key = `${spec.key}@${w}x${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // One at a time: they share a renderer and scene.
  const p: Promise<string | null> = queue.then(() => snapshotNow(spec, w, h));
  queue = p.catch(() => null);
  cache.set(key, p);
  return p;
}

let queue: Promise<unknown> = Promise.resolve();

async function snapshotNow(spec: CarSpec, w: number, h: number): Promise<string | null> {
  const car = await makeCar(spec);
  try {
    if (shared && shared.renderer.getContext().isContextLost()) {
      shared.renderer.dispose();
      shared = null;
    }
    if (!shared) {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(2);
      const scene = new THREE.Scene();
      lights(scene, renderer);
      shared = { renderer, scene, camera: new THREE.PerspectiveCamera(28, w / h, 0.05, 100) };
    }
    const { renderer, scene, camera } = shared;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    scene.add(car);
    frame(camera, null, Math.max(spec.length, spec.width * 1.6) * 0.92, spec.height, w / h);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    scene.remove(car);
    disposeTree(car);
    return url;
  } catch {
    return null;
  }
}
