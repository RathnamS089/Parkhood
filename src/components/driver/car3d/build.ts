/**
 * Procedural low-poly vehicles, drawn in code from a CarSpec. Generic shapes
 * only: no logos, badges or third-party 3D assets.
 *
 * Axes: x along the length (front is +x), y up (ground at 0), z across the
 * width. The group is centred on x and z, so a bay drawn around the origin
 * lines up with it.
 */
import * as THREE from "three";
import type { BodyStyle, CarSpec } from "./spec";

type Pt = [number, number];

/** Side profiles, x from the front bumper (0) to the rear (1), y as a share of height. */
const PROFILE: Record<"hatchback" | "sedan" | "suv" | "muv", { body: Pt[]; belt: number; frontLight: number; rearLight: number }> = {
  hatchback: {
    body: [[0, 0.17], [0, 0.42], [0.04, 0.5], [0.25, 0.56], [0.45, 0.95], [0.84, 0.97], [0.96, 0.8], [1, 0.58], [1, 0.17]],
    belt: 0.58, frontLight: 0.42, rearLight: 0.62,
  },
  sedan: {
    body: [[0, 0.18], [0, 0.45], [0.03, 0.52], [0.3, 0.58], [0.45, 0.94], [0.71, 0.95], [0.85, 0.62], [1, 0.58], [1, 0.18]],
    belt: 0.6, frontLight: 0.45, rearLight: 0.52,
  },
  suv: {
    body: [[0, 0.2], [0, 0.55], [0.03, 0.62], [0.22, 0.66], [0.35, 0.95], [0.91, 0.97], [0.98, 0.86], [1, 0.6], [1, 0.2]],
    belt: 0.66, frontLight: 0.55, rearLight: 0.66,
  },
  muv: {
    body: [[0, 0.19], [0, 0.52], [0.03, 0.6], [0.18, 0.63], [0.31, 0.96], [0.95, 0.97], [1, 0.86], [1, 0.19]],
    belt: 0.63, frontLight: 0.52, rearLight: 0.66,
  },
};

export interface CarMaterials {
  paint: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  tyre: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
}

export function carMaterials(spec: Pick<CarSpec, "paint" | "electric">): CarMaterials {
  return {
    paint: new THREE.MeshStandardMaterial({ color: spec.paint, metalness: 0.55, roughness: 0.32 }),
    glass: new THREE.MeshStandardMaterial({ color: "#1b2733", metalness: 0.2, roughness: 0.08 }),
    trim: new THREE.MeshStandardMaterial({ color: "#26292d", metalness: 0.1, roughness: 0.75 }),
    tyre: new THREE.MeshStandardMaterial({ color: "#141517", roughness: 0.9 }),
    rim: new THREE.MeshStandardMaterial({ color: "#c9ced3", metalness: 0.85, roughness: 0.25 }),
    head: new THREE.MeshStandardMaterial({ color: "#fbf7e6", emissive: "#fff3c4", emissiveIntensity: 0.6 }),
    tail: new THREE.MeshStandardMaterial({ color: "#b3121f", emissive: "#d01a2a", emissiveIntensity: 0.5 }),
    plate: new THREE.MeshStandardMaterial({ color: "#f4f4f0", roughness: 0.6 }),
    accent: new THREE.MeshStandardMaterial({ color: spec.electric ? "#1e7bd8" : "#3a3f45", metalness: 0.4, roughness: 0.4 }),
  };
}

/** Keep the part of a polygon at or above y = cut (Sutherland–Hodgman against one edge). */
export function clipAbove(poly: Pt[], cut: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a[1] >= cut;
    const bIn = b[1] >= cut;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (cut - a[1]) / (b[1] - a[1]);
      out.push([a[0] + t * (b[0] - a[0]), cut]);
    }
  }
  return out;
}

function shapeOf(points: Pt[], L: number, H: number, scale = 1): THREE.Shape {
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
  const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
  const shape = new THREE.Shape();
  points.forEach(([px, py], i) => {
    const x = (0.5 - (cx + (px - cx) * scale)) * L;
    const y = (cy + (py - cy) * scale) * H;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

function extrude(shape: THREE.Shape, depth: number, bevel: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, -depth / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function wheel(r: number, w: number, m: CarMaterials, spokes = 5): THREE.Group {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 24), m.tyre);
  tyre.rotation.x = Math.PI / 2;
  tyre.castShadow = true;
  g.add(tyre);
  for (const side of [1, -1]) {
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.012, 20), m.rim);
    rim.rotation.x = Math.PI / 2;
    rim.position.z = side * (w / 2 + 0.004);
    g.add(rim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.16, 0.02, 10), m.trim);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = side * (w / 2 + 0.012);
    g.add(hub);
    for (let i = 0; i < spokes; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(r * 0.09, r * 0.5, 0.01), m.trim);
      const a = (i / spokes) * Math.PI * 2;
      spoke.position.set(Math.sin(a) * r * 0.33, Math.cos(a) * r * 0.33, side * (w / 2 + 0.011));
      spoke.rotation.z = -a;
      g.add(spoke);
    }
  }
  return g;
}

function buildFourWheeler(spec: CarSpec, style: keyof typeof PROFILE, m: CarMaterials): THREE.Group {
  const { length: L, width: W, height: H } = spec;
  const p = PROFILE[style];
  const g = new THREE.Group();
  const bevel = Math.min(0.05, W * 0.03);
  const core = W * 0.9 - bevel * 2;

  // Painted body, then a glass greenhouse a touch larger so windows show on
  // every side, a painted roof panel over it and pillars between windows.
  // Shapes are drawn inside the bevel so the outer size stays L x W x H.
  const sL = L - bevel * 2;
  const sH = H - bevel;
  g.add(extrude(shapeOf(p.body, sL, sH), core, bevel, m.paint));
  const green = clipAbove(p.body, p.belt);
  g.add(extrude(shapeOf(green, sL, sH), core, bevel + 0.006, m.glass));

  const roofPts = green.filter(([, y]) => y > 0.9);
  const rx0 = Math.min(...roofPts.map(([x]) => x));
  const rx1 = Math.max(...roofPts.map(([x]) => x));
  const roofY = Math.max(...roofPts.map(([, y]) => y)) * sH + bevel;
  const roofLen = (rx1 - rx0) * sL;
  const roofX = (0.5 - (rx0 + rx1) / 2) * sL;
  g.add(box(roofLen * 1.04, 0.03, core + bevel * 2 + 0.03, m.paint, roofX, roofY + 0.012, 0));
  if (style === "suv" || style === "muv") {
    // Roof rails on the taller bodies.
    for (const s of [1, -1]) g.add(box(roofLen * 0.8, 0.03, 0.03, m.trim, roofX, roofY + 0.05, s * W * 0.36));
  }
  const beltY = p.belt * sH + bevel * 0.5;
  const pillarH = roofY - beltY;
  const bX = roofX + roofLen * 0.12;
  for (const s of [1, -1]) {
    const z = s * (core / 2 + bevel + 0.012);
    g.add(box(0.07, pillarH, 0.012, m.paint, bX, beltY + pillarH / 2, z));
    if (style === "muv" || style === "suv") g.add(box(0.07, pillarH, 0.012, m.paint, roofX - roofLen * 0.3, beltY + pillarH / 2, z));
    // Side trim strip and door handles.
    g.add(box(L * 0.62, 0.035, 0.01, m.trim, L * 0.02, H * 0.27, s * (core / 2 + bevel + 0.004)));
    g.add(box(0.12, 0.022, 0.02, m.trim, bX + 0.25, beltY - 0.07, s * (core / 2 + bevel + 0.008)));
    g.add(box(0.12, 0.022, 0.02, m.trim, bX - 0.55, beltY - 0.07, s * (core / 2 + bevel + 0.008)));
    // Mirrors.
    const mirrorX = (0.5 - green[0][0]) * L - 0.05;
    g.add(box(0.1, 0.07, 0.14, m.paint, mirrorX, beltY + 0.05, s * (W / 2 + 0.02)));
  }

  // Face: headlights, grille, plates, bumpers, tail lights.
  const front = L / 2;
  const rear = -L / 2;
  const fy = p.frontLight * H - 0.06;
  const ry = p.rearLight * H - 0.08;
  const outer = W / 2;
  for (const s of [1, -1]) {
    g.add(box(0.05, 0.07, W * 0.2, m.head, front + 0.01, fy, s * (outer - W * 0.15)));
    g.add(box(0.05, 0.08, W * 0.17, m.tail, rear - 0.01, ry, s * (outer - W * 0.13)));
    // Daytime light strip under the headlamp.
    g.add(box(0.02, 0.012, W * 0.16, m.head, front + 0.03, fy - 0.06, s * (outer - W * 0.16)));
  }
  if (spec.electric) {
    // Closed panel with a thin light bar across the nose.
    g.add(box(0.03, 0.012, W * 0.5, m.head, front + 0.012, fy + 0.03, 0));
    g.add(box(0.03, 0.08, W * 0.36, m.accent, front + 0.006, fy - 0.07, 0));
  } else {
    g.add(box(0.03, 0.1, W * 0.38, m.trim, front + 0.006, fy - 0.04, 0));
    for (let i = 0; i < 3; i++) g.add(box(0.035, 0.008, W * 0.36, m.rim, front + 0.012, fy - 0.075 + i * 0.03, 0));
    // Exhaust tip.
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 10), m.rim);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(rear - 0.02, H * 0.15, -W * 0.3);
    g.add(pipe);
  }
  const bumperY = H * 0.2;
  g.add(box(0.07, 0.11, W * 0.94, m.trim, front + 0.0, bumperY, 0));
  g.add(box(0.07, 0.11, W * 0.94, m.trim, rear - 0.0, bumperY, 0));
  g.add(box(0.02, 0.1, 0.42, m.plate, front + 0.045, bumperY + 0.06, 0));
  g.add(box(0.02, 0.1, 0.42, m.plate, rear - 0.045, ry - 0.14, 0));

  // Wheels, with dark arches so they read as set into the body.
  const r = Math.min(0.34, Math.max(0.26, H * 0.2));
  const tw = Math.min(0.24, W * 0.12);
  const axles = [L * (0.5 - 0.17), L * (0.5 - 0.82)];
  for (const x of axles) {
    for (const s of [1, -1]) {
      const wl = wheel(r, tw, m);
      wl.position.set(x, r, s * (W / 2 - tw / 2 - 0.01));
      g.add(wl);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.012, 20, 1, false, -Math.PI / 2, Math.PI), m.trim);
      arch.rotation.x = Math.PI / 2;
      arch.position.set(x, r, s * (core / 2 + bevel + 0.002));
      g.add(arch);
    }
  }
  return g;
}

function buildScooter(spec: CarSpec, m: CarMaterials): THREE.Group {
  const { length: L, height: H } = spec;
  const g = new THREE.Group();
  const r = 0.23;
  const fx = L / 2 - r - 0.04;
  const rx = -L / 2 + r + 0.06;
  for (const x of [fx, rx]) {
    const w = wheel(r, 0.11, m, 6);
    w.position.set(x, r, 0);
    g.add(w);
  }
  // Step-through floorboard between the apron and the rear body.
  const floorFrom = rx + 0.32;
  const floorTo = fx - 0.22;
  g.add(box(floorTo - floorFrom, 0.07, 0.34, m.trim, (floorFrom + floorTo) / 2, r + 0.03, 0));
  // Front apron rising from the floor and leaning back, with a mudguard over the wheel.
  const apronH = H * 0.62;
  const apron = box(0.1, apronH, 0.38, m.paint, fx - 0.2, r + apronH / 2, 0);
  apron.rotation.z = 0.22;
  g.add(apron);
  g.add(box(0.36, 0.05, 0.16, m.paint, fx, r * 2 + 0.03, 0));
  // Rounded rear body over the back wheel, seat on top, grab rail behind.
  const rearBody = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), m.paint);
  rearBody.scale.set(L * 0.5, 0.36, 0.38);
  rearBody.position.set(rx + 0.22, r + 0.24, 0);
  rearBody.castShadow = true;
  g.add(rearBody);
  g.add(box(L * 0.36, 0.08, 0.28, m.trim, rx + 0.36, r + 0.44, 0));
  g.add(box(0.2, 0.03, 0.3, m.rim, rx - 0.02, r + 0.42, 0));
  // Steering column, handlebar with mirrors, headlamp, tail lamp, plate.
  const barX = fx - 0.34;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, H * 0.36, 10), m.trim);
  col.position.set(fx - 0.27, H * 0.78, 0);
  col.rotation.z = 0.22;
  g.add(col);
  g.add(box(0.06, 0.05, 0.66, m.trim, barX, H * 0.95, 0));
  g.add(box(0.14, 0.12, 0.26, m.paint, barX + 0.03, H * 0.93, 0));
  g.add(box(0.03, 0.07, 0.14, m.head, barX + 0.11, H * 0.93, 0));
  for (const s of [1, -1]) {
    g.add(box(0.015, 0.12, 0.015, m.trim, barX - 0.02, H * 0.95 + 0.07, s * 0.22));
    g.add(box(0.03, 0.05, 0.09, m.rim, barX - 0.02, H * 0.95 + 0.14, s * 0.22));
  }
  g.add(box(0.03, 0.05, 0.16, m.tail, -L / 2 + 0.05, r + 0.3, 0));
  g.add(box(0.015, 0.09, 0.16, m.plate, -L / 2 + 0.07, r + 0.16, 0));
  if (spec.electric) g.add(box(L * 0.3, 0.02, 0.01, m.accent, rx + 0.22, r + 0.24, 0.19));
  return g;
}

function buildMotorcycle(spec: CarSpec, m: CarMaterials): THREE.Group {
  const { length: L, height: H } = spec;
  const g = new THREE.Group();
  const r = 0.3;
  const fx = L / 2 - r;
  const rx = -L / 2 + r;
  for (const x of [fx, rx]) {
    const w = wheel(r, 0.12, m, 5);
    w.position.set(x, r, 0);
    g.add(w);
  }
  // Frame spine, tank, seat, engine block, exhaust, forks, swingarm.
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), m.paint);
  tank.scale.set(0.5, 0.22, 0.3);
  tank.position.set(L * 0.08, H * 0.7, 0);
  tank.castShadow = true;
  g.add(tank);
  g.add(box(0.5, 0.08, 0.24, m.trim, -L * 0.15, H * 0.66, 0));
  const tail = box(0.34, 0.07, 0.18, m.paint, -L * 0.33, H * 0.68, 0);
  tail.rotation.z = 0.18;
  g.add(tail);
  g.add(box(0.36, 0.3, 0.26, m.rim, 0, r + 0.12, 0));
  g.add(box(0.2, 0.16, 0.3, m.trim, 0.02, r + 0.02, 0));
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.7, 12), m.rim);
  pipe.rotation.z = Math.PI / 2 - 0.12;
  pipe.position.set(-L * 0.22, r - 0.02, 0.17);
  if (!spec.electric) g.add(pipe);
  for (const s of [1, -1]) {
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, H * 0.65, 8), m.rim);
    fork.rotation.z = 0.42;
    fork.position.set(fx - 0.12, H * 0.48, s * 0.08);
    g.add(fork);
    const arm = box(0.55, 0.04, 0.03, m.trim, rx + 0.28, r + 0.05, s * 0.09);
    arm.rotation.z = 0.1;
    g.add(arm);
  }
  g.add(box(0.05, 0.04, 0.74, m.trim, fx - 0.28, H * 0.86, 0));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), m.head);
  lamp.position.set(fx - 0.18, H * 0.74, 0);
  g.add(lamp);
  g.add(box(0.03, 0.05, 0.12, m.tail, -L / 2 + 0.16, H * 0.66, 0));
  g.add(box(0.015, 0.09, 0.16, m.plate, -L / 2 + 0.18, H * 0.56, 0));
  g.add(box(0.3, 0.025, 0.16, m.paint, fx, r * 2 + 0.02, 0));
  if (spec.electric) g.add(box(0.36, 0.03, 0.27, m.accent, 0, r + 0.12, 0));
  return g;
}

export function buildCar(spec: CarSpec, materials = carMaterials(spec)): THREE.Group {
  const style: BodyStyle = spec.style;
  const g =
    style === "scooter" ? buildScooter(spec, materials)
    : style === "motorcycle" ? buildMotorcycle(spec, materials)
    : buildFourWheeler(spec, style, materials);
  g.name = `car:${spec.key}`;
  return g;
}

/** Free every geometry and material under an object. */
export function disposeTree(obj: THREE.Object3D): void {
  const mats = new Set<THREE.Material>();
  const walk = (o: THREE.Object3D) => {
    // Loaded models share geometry and textures with a cached template.
    if (o.userData.keep) return;
    o.children.forEach(walk);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => mats.add(m));
    }
  };
  walk(obj);
  mats.forEach((m) => m.dispose());
}
