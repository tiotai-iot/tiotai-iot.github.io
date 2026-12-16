import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* A villa community at dusk. Everything is modelled here; there are no image files.
   The page moves it by changing `story` (scroll) and `demo` (clicks), then this file draws the result. */
export const story = {
  px: 12, py: 23, pz: 100, tx: 0, ty: 14, tz: 0, side: 0, up: 0,
  night: 0, wave: 0, leak: 0, fixed: 0, energy: 0, gate: 0, end: 0,
};
/* the last view, at night, behind the waitlist */
const END = { px: -34, py: 27, pz: 108, tx: 0, ty: 17, tz: 0, night: 1 };
export const demo = { on: 0, px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, leak: 0, fixed: 0, old: 0, energy: 0, doors: 0, locked: 0 };

const small = Math.min(innerWidth, innerHeight) < 700;
const COLOR = { night: '#0b1220', dusk: '#2b3c55', haze: '#c9a79c', light: '#ffc46b', alert: '#ff5a36', safe: '#58d6a0' };
const c = (hex) => new THREE.Color(hex);
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/* ---------- where things stand ---------- */
const RINGS = [[22, 16], [34, 26], [46, 34], [58, 44]];
const villas = [];
RINGS.forEach(([radius, count], ring) => {
  const gap = Math.asin(7.5 / radius); // the boulevard
  for (let i = 0; i < count; i += 1) {
    const angle = Math.PI / 2 + gap + ((i + 0.5) / count) * (Math.PI * 2 - gap * 2);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    villas.push({ x, z, radius, turn: Math.atan2(x, z) + (ring % 2 ? Math.PI : 0), kind: random() > 0.5 ? 1 : 0 });
  }
});
const near = (radius, degrees) => villas.reduce((best, v) => {
  const far = (w) => Math.hypot(w.x - Math.cos(degrees * Math.PI / 180) * radius, w.z - Math.sin(degrees * Math.PI / 180) * radius);
  return far(v) < far(best) ? v : best;
});
/* the villas the story talks about */
export const places = {
  leak: near(46, 42), energy: near(34, 128), old: near(34, -20), doors: { x: 0, z: -9 }, gate: { x: 0, z: 72 },
};
const idOf = (place) => villas.indexOf(place);

/* ---------- shared shader pieces ---------- */
const shared = {
  time: { value: 0 }, night: { value: 0 }, wave: { value: 0 }, energy: { value: 0 },
  fogColor: { value: new THREE.Color() },
  markId: { value: [idOf(places.leak), idOf(places.energy), idOf(places.old)] },
  markColor: { value: [c(COLOR.alert), c(COLOR.alert), c(COLOR.safe)] },
  markOn: { value: [0, 0, 0] },
};
const SKY = `
  uniform float night;
  vec3 sky(vec3 dir) {
    float h = max(dir.y, 0.0);
    vec3 sun = normalize(vec3(-0.45, 0.03, -1.0));
    float toSun = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), normalize(vec3(sun.x, 0.0, sun.z))), 0.0), 3.0);
    vec3 low = mix(vec3(0.16, 0.20, 0.31), vec3(0.80, 0.37, 0.24), toSun * 0.85);
    vec3 mid = mix(vec3(0.075, 0.115, 0.205), vec3(0.19, 0.145, 0.20), toSun * 0.7);
    vec3 top = vec3(0.016, 0.034, 0.078);
    vec3 dusk = mix(mix(low, mid, smoothstep(0.0, 0.13, h)), top, smoothstep(0.08, 0.5, h));
    vec3 late = mix(vec3(0.030, 0.050, 0.095), vec3(0.004, 0.008, 0.019), smoothstep(0.0, 0.4, h));
    return mix(dusk, late, night);
  }`;
const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
/* lights come on as the wave from the clubhouse reaches them; a marked villa takes its state's colour */
const LIT = `
  uniform float wave, energy; uniform float markId[3]; uniform vec3 markColor[3]; uniform float markOn[3];
  attribute float distanceOut, before, after, villa;
  varying vec3 tint; varying float glow; varying float depth;
  void light(vec3 warm) {
    float reached = smoothstep(0.0, 7.0, wave - distanceOut);
    float front = reached * (1.0 - smoothstep(4.0, 22.0, wave - distanceOut));
    glow = mix(before, after, reached) + front * 0.9;
    tint = warm;
    for (int i = 0; i < 3; i++) if (abs(villa - markId[i]) < 0.5) {
      tint = mix(tint, markColor[i], markOn[i]); glow = mix(glow, 1.5, markOn[i]);
    }
  }`;

/* ---------- helpers ---------- */
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
function paint(geometry, hex) {
  const color = c(hex);
  const count = geometry.attributes.position.count;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [color.r, color.g, color.b]).flat(), 3));
  return geometry.index ? geometry.toNonIndexed() : geometry;
}
const dummy = new THREE.Object3D();
function matrix(x, y, z, turn = 0, sx = 1, sy = sx, sz = sx) {
  dummy.position.set(x, y, z); dummy.rotation.set(0, turn, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
  return dummy.matrix.clone();
}
function many(geometry, material, matrices, shadows = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = shadows; mesh.receiveShadow = shadows; mesh.frustumCulled = false;
  return mesh;
}
const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });

/* ---------- villas ---------- */
const WALL = '#b9aa9c'; const WALL2 = '#8f8279'; const SLAB = '#d3c7ba'; const WOOD = '#5a4236'; const LAWN = '#27382c'; const PAVE = '#5b5450';
const WINDOWS = [
  [[-1.5, 2.25, 1.83, 0.9, 1.0, 0], [-0.1, 2.25, 1.83, 1.1, 1.0, 0], [-0.9, 0.85, 1.83, 1.9, 1.2, 0], [2.0, 0.85, 1.73, 1.5, 1.05, 0],
    [-1.3, 2.2, -1.83, 1.0, 0.9, 0], [0.1, 2.2, -1.83, 0.8, 0.9, 0], [-0.5, 0.9, -1.83, 1.2, 1.0, 0], [2.0, 0.9, -1.33, 1.3, 0.8, 0],
    [-2.33, 2.2, 0.4, 1.3, 0.9, 1], [3.13, 0.9, 0.2, 1.4, 0.9, 1], [0.93, 2.35, 0.5, 1.2, 0.9, 1]],
  [[-1.6, 0.9, 1.63, 2.0, 1.25, 0], [1.3, 2.4, 1.93, 2.0, 1.15, 0], [1.3, 0.85, 1.6, 1.4, 1.1, 0],
    [-1.6, 0.95, -1.63, 1.4, 0.9, 0], [1.2, 2.35, -1.63, 1.6, 0.95, 0], [1.2, 0.9, -1.63, 1.0, 0.9, 0],
    [2.83, 2.35, 0.2, 1.8, 0.95, 1], [2.83, 0.9, 0.0, 1.1, 0.9, 1], [-3.03, 0.95, 0.1, 1.5, 0.9, 1], [-0.23, 2.5, 0.2, 1.4, 0.8, 1]],
];
const garden = () => [
  box(7.2, 0.06, 7.6, 0.2, 0.03, 0.4, LAWN), box(1.5, 0.08, 2.6, 0.6, 0.05, 3.0, PAVE),
  box(7.4, 0.75, 0.14, 0.2, 0.37, -3.4, WALL2), box(0.14, 0.75, 7.6, -3.45, 0.37, 0.4, WALL2), box(0.14, 0.75, 7.6, 3.85, 0.37, 0.4, WALL2),
  box(2.4, 0.75, 0.14, -2.3, 0.37, 4.2, WALL2), box(2.2, 0.75, 0.14, 2.8, 0.37, 4.2, WALL2),
];
const villaShapes = [
  mergeGeometries([...garden(),
    box(3.2, 3.0, 3.6, -0.7, 1.5, 0, WALL), box(2.2, 1.7, 3.0, 2.0, 0.85, 0.2, WALL2), box(1.0, 3.8, 1.2, -1.9, 1.9, -1.2, WALL2),
    box(3.6, 0.16, 4.1, -0.7, 3.06, 0.1, SLAB), box(2.5, 0.14, 3.5, 2.1, 1.76, 0.3, SLAB), box(2.2, 0.1, 0.9, -0.8, 1.62, 2.2, SLAB),
    box(0.7, 1.35, 0.06, 0.45, 0.68, 1.82, WOOD), box(0.9, 0.5, 0.7, -0.2, 3.4, -0.8, WALL2)]),
  mergeGeometries([...garden(),
    box(5.8, 1.75, 3.2, -0.1, 0.87, 0, WALL2), box(3.0, 1.55, 3.5, 1.3, 2.52, 0.15, WALL), box(3.4, 0.15, 4.0, 1.3, 3.36, 0.2, SLAB),
    box(3.1, 0.14, 3.7, -1.6, 1.82, 0.1, SLAB), box(0.12, 1.7, 0.12, -2.9, 0.85, 2.3, SLAB), box(2.9, 0.1, 1.2, -1.6, 1.7, 2.0, SLAB),
    box(0.7, 1.35, 0.06, 0.2, 0.68, 1.62, WOOD), box(1.0, 0.45, 0.8, 2.0, 3.65, -0.6, WALL2)]),
];
function buildVillas(world) {
  villaShapes.forEach((shape, kind) => world.add(many(shape, solid, villas.filter((v) => v.kind === kind).map((v) => matrix(v.x, 0, v.z, v.turn)))));

  const panes = []; const pools = []; const info = { distanceOut: [], before: [], after: [], villa: [] };
  villas.forEach((v, id) => {
    const at = matrix(v.x, 0, v.z, v.turn);
    WINDOWS[v.kind].forEach(([x, y, z, w, h, sideways]) => {
      panes.push(at.clone().multiply(matrix(x, y, z, sideways ? Math.PI / 2 : 0, w, h, 0.05)));
      const on = random();
      info.distanceOut.push(Math.hypot(v.x, v.z)); info.villa.push(id);
      info.before.push(on > 0.72 ? 0.55 : 0.045); info.after.push(on > 0.3 ? 0.65 + random() * 0.75 : 0.12);
    });
    if (id % 3 === 0) pools.push(at.clone().multiply(matrix(-1.9, 0.07, 3.1, 0, 2.2, 0.06, 1.3)));
  });
  const attach = (geometry, data) => {
    Object.entries(data).forEach(([name, values]) => geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), 1)));
    return geometry;
  };
  const litMaterial = (vertex, fragment, more = {}) => new THREE.ShaderMaterial({
    uniforms: shared, vertexShader: `${LIT}\nvarying vec2 at;\nvoid main() { at = uv; ${vertex} }`,
    fragmentShader: `uniform vec3 fogColor; varying vec3 tint; varying float glow; varying float depth; varying vec2 at;\nvoid main() { ${fragment} ${FINISH} }`, ...more,
  });
  const place = 'vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); depth = -p.z; gl_Position = projectionMatrix * p;';

  world.add(many(attach(new THREE.BoxGeometry(), info), litMaterial(
    `light(vec3(1.0, 0.47, 0.13)); ${place}`,
    `float shade = 0.5 + 0.5 * clamp(at.y, 0.0, 1.0); vec3 glass = vec3(0.03, 0.045, 0.07);
     float frame = step(0.04, at.x) * step(at.x, 0.96) * step(0.035, abs(at.x - 0.5));
     gl_FragColor = vec4(mix(glass, mix(glass, tint * glow * shade * 1.5, frame), 1.0), 1.0);
     gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(110.0, 420.0, depth) * 0.6);`,
  ), panes, false));

  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const each = (f) => villas.map(f);
  const perVilla = (before, after) => ({
    distanceOut: each((v) => Math.hypot(v.x, v.z)), before: each(() => before), after: each(() => after * (0.7 + random() * 0.5)), villa: each((_, id) => id),
  });
  // warm light spilling onto the ground around each home
  world.add(many(attach(new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2), perVilla(0.1, 0.5)), litMaterial(
    `light(vec3(1.0, 0.5, 0.18)); ${place}`,
    `float d = length(at - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2); gl_FragColor = vec4(tint * glow * a * 0.42, 1.0);`, additive,
  ), each((v) => matrix(v.x, 0.12, v.z)), false));

  // how much energy each home used, as a column of light
  const used = perVilla(0, 1);
  used.used = each((v) => (v === places.energy ? 17 : 1.6 + random() * 6.2));
  const columns = attach(new THREE.BoxGeometry(1.5, 1, 1.5).translate(0, 0.5, 0), used);
  world.add(many(columns, litMaterial(
    `light(vec3(1.0, 0.6, 0.25)); vec3 q = position; q.y *= used * energy + 0.001;
     vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(q, 1.0); depth = -p.z; gl_Position = projectionMatrix * p;`,
    `gl_FragColor = vec4(tint * (0.10 + 0.5 * pow(clamp(at.y, 0.0, 1.0), 3.0)) * energyOn, 1.0);`, additive,
  ), each((v) => matrix(v.x, 3.5, v.z, v.turn)), false));
  const material = world.children.at(-1).material;
  material.vertexShader = material.vertexShader.replace('attribute float distanceOut', 'attribute float used;\nattribute float distanceOut');
  material.fragmentShader = `uniform float energy;\n#define energyOn energy\n${material.fragmentShader}`;

  world.add(many(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.52, 0.6) }), pools, false));
}

/* ---------- planting, lamps, roads ---------- */
function palmShape() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.09, 0.17, 5, 6, 5).translate(0, 2.5, 0);
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i += 1) p.setX(i, p.getX(i) + (p.getY(i) / 5) ** 2 * 0.5);
  parts.push(paint(trunk, '#5d4a3e'));
  for (let i = 0; i < 13; i += 1) {
    const length = 1.9 + random() * 0.6;
    const frond = new THREE.PlaneGeometry(0.42, length, 2, 6).translate(0, length / 2, 0);
    const q = frond.attributes.position;
    const lift = i % 2 ? 0.75 : 0.25;
    for (let k = 0; k < q.count; k += 1) {
      const t = q.getY(k) / length;
      const x = q.getX(k) * (1 - t * 0.85) * (0.4 + t * 2.4 * (1 - t) + 0.3);
      q.setXYZ(k, x, lift * t * 1.5 - t * t * 2.1 - Math.abs(x) * 0.7, t * length * 0.86);
    }
    parts.push(paint(frond.rotateY((i / 13) * Math.PI * 2).translate(0.5, 5, 0), i % 2 ? '#3c5540' : '#2f4636'));
  }
  parts.forEach((g) => g.computeVertexNormals());
  return mergeGeometries(parts);
}
function buildPlanting(world) {
  const palms = []; const lamps = []; const free = (x, z) => villas.every((v) => Math.hypot(v.x - x, v.z - z) > 4.9);
  for (let z = 20; z < 66; z += 7) for (const x of [-5.6, 5.6]) palms.push([x, z, 1.15]);
  for (let i = 0; i < 18; i += 1) { const a = (i / 18) * Math.PI * 2; palms.push([Math.cos(a) * 13.6, 2 + Math.sin(a) * 12.4, 0.95]); }
  for (let tries = 0; palms.length < (small ? 170 : 300) && tries < 4000; tries += 1) {
    const a = random() * Math.PI * 2; const r = 17 + random() * 51;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const onRoad = [28, 40, 52].some((road) => Math.abs(r - road) < 2.1);
    if (free(x, z) && !onRoad && !(Math.abs(x) < 7.5 && z > 0)) palms.push([x, z, 0.6 + random() * 0.5]);
  }
  const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  world.add(many(palmShape(), leaf, palms.filter(([x, z]) => !(Math.abs(x) < 8 && ((z < -5 && z > -16) || (z > 9 && z < 17)))).map(([x, z, s]) => matrix(x, 0, z, random() * 6, s))));

  for (let z = 17; z < 66; z += 7) for (const x of [-4.2, 4.2]) lamps.push([x, z]);
  [28, 40, 52].forEach((r) => {
    const count = Math.round(r * 0.55);
    for (let i = 0; i < count; i += 1) { const a = (i / count) * Math.PI * 2 + 0.2; if (Math.abs(Math.cos(a) * r) > 6 || Math.sin(a) < 0) lamps.push([Math.cos(a) * (r + 1.9), Math.sin(a) * (r + 1.9)]); }
  });
  world.add(many(new THREE.CylinderGeometry(0.035, 0.05, 2.6, 5).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: '#23272f' }), lamps.map(([x, z]) => matrix(x, 0, z)), false));
  world.add(many(new THREE.SphereGeometry(0.13, 8, 6).translate(0, 2.65, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.7, 0.85) }), lamps.map(([x, z]) => matrix(x, 0, z)), false));
  const spill = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 at; void main() { float a = pow(max(1.0 - length(at - 0.5) * 2.0, 0.0), 2.4); gl_FragColor = vec4(vec3(1.0, 0.62, 0.3) * a * 0.34, 1.0); ${FINISH} }`,
  });
  world.add(many(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), spill, lamps.map(([x, z]) => matrix(x, 0.14, z)), false));
}
function buildGround(world) {
  const flat = (geometry, hex, y, roughness = 0.95) => {
    const mesh = new THREE.Mesh(geometry.rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: hex, roughness }));
    mesh.position.y = y; mesh.receiveShadow = true; world.add(mesh); return mesh;
  };
  const dunes = new THREE.PlaneGeometry(1100, 1100, 150, 150);
  const p = dunes.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const [x, y] = [p.getX(i), p.getY(i)];
    const out = THREE.MathUtils.smoothstep(Math.hypot(x, y), 92, 260);
    const road = THREE.MathUtils.smoothstep(Math.abs(x), 8, 40);
    p.setZ(i, out * road * (5 + 6 * Math.sin(x * 0.021 + y * 0.013) + 4 * Math.sin(y * 0.034 - x * 0.012) + 2 * Math.sin(x * 0.07 + y * 0.05)) - 0.1);
  }
  dunes.computeVertexNormals();
  flat(dunes, '#7a6357', 0);
  flat(new THREE.CircleGeometry(73, 96), '#4a453f', 0.0);
  [[28, 1.7], [40, 1.7], [52, 1.7], [66, 1.7]].forEach(([r, w]) => flat(new THREE.RingGeometry(r - w, r + w, 128), '#2a2c32', 0.05, 0.6));
  flat(new THREE.PlaneGeometry(7, 200).translate(0, -115, 0), '#2a2c32', 0.06, 0.6);
  flat(new THREE.PlaneGeometry(0.16, 190).translate(0, -115, 0), '#b8a894', 0.08);
  flat(new THREE.CircleGeometry(16.5, 72), '#6b625a', 0.07);
  flat(new THREE.RingGeometry(11.2, 16.2, 72), '#2a3c2f', 0.09);
}

/* ---------- clubhouse, lake, gate, skyline ---------- */
let gateLeaves; let gateLight; let doorLights;
function buildCentre(world) {
  const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: c(hex).multiplyScalar(k) });
  const add = (geometry, material, shadows = true) => { const m = new THREE.Mesh(geometry, material); m.castShadow = shadows; m.receiveShadow = shadows; world.add(m); return m; };
  const columns = []; for (let x = -8; x <= 8; x += 2) columns.push(box(0.2, 3.4, 0.2, x, 1.7, -6.3, SLAB));
  add(mergeGeometries([box(17, 3.2, 5, 0, 1.6, -10.5, WALL2), box(19, 0.28, 8, 0, 3.5, -9.2, SLAB), box(7, 1.9, 3.6, 2.5, 4.5, -10.6, WALL), box(7.6, 0.2, 4.4, 2.5, 5.5, -10.5, SLAB), box(18, 0.2, 3, 0, 0.12, -6.8, PAVE), ...columns]), solid);
  for (let x = -7; x <= 7; x += 2) add(new THREE.BoxGeometry(1.75, 2.5, 0.06).translate(x, 1.5, -7.96), glow('#ff9c3f', Math.abs(x) < 4 ? 1.25 : 0.8), false);
  add(new THREE.BoxGeometry(6, 1.1, 0.06).translate(2.5, 4.5, -8.78), glow('#ff9c3f', 0.7), false);
  doorLights = [-6, -2, 2, 6].map((x) => add(new THREE.BoxGeometry(1.5, 0.14, 0.14).translate(x, 3.05, -6.1), glow(COLOR.safe, 0), false));

  const water = new THREE.Mesh(new THREE.CircleGeometry(11, 96).scale(1, 0.82, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: 'varying vec3 at; void main() { vec4 p = modelMatrix * vec4(position, 1.0); at = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `${SKY} uniform float time; varying vec3 at;
      void main() {
        vec2 q = at.xz;
        vec2 slope = vec2(cos(q.x * 1.7 + time * 0.8) + cos(q.x * 3.1 - q.y * 2.3 + time * 1.3) * 0.7, cos(q.y * 2.1 - time * 0.7) + cos(q.y * 4.3 + q.x * 1.9 - time * 1.1) * 0.7) * 0.018;
        vec3 ray = normalize(at - cameraPosition);
        vec3 bounce = reflect(ray, normalize(vec3(slope.x, 1.0, slope.y)));
        vec3 seen = sky(bounce);
        float hit = (-8.0 - at.z) / min(bounce.z, -0.001);
        vec3 wall = at + bounce * hit;
        if (bounce.z < 0.0 && abs(wall.x) < 8.0 && wall.y < 3.0) seen = vec3(1.0, 0.42, 0.1) * (0.35 + 0.65 * step(0.14, abs(fract(wall.x * 0.5) - 0.5)));
        float edge = pow(clamp(1.0 + ray.y, 0.0, 1.0), 3.0);
        vec3 deep = vec3(0.006, 0.085, 0.115) * (0.75 + 12.0 * abs(slope.x * slope.y) * 60.0);
        gl_FragColor = vec4(mix(deep, seen, 0.12 + 0.75 * edge), 1.0); ${FINISH}
      }`,
  }));
  water.position.set(0, 0.16, 2.4); world.add(water);

  // perimeter wall and gate
  const wall = [];
  for (let i = 0; i < 150; i += 1) { const a = (i / 150) * Math.PI * 2; const [x, z] = [Math.cos(a) * 72, Math.sin(a) * 72]; if (!(Math.abs(x) < 8 && z > 0)) wall.push(matrix(x, 0, z, -a + Math.PI / 2)); }
  world.add(many(box(3.08, 1.7, 0.25, 0, 0.85, 0, WALL2), solid, wall));
  add(mergeGeometries([box(1.5, 4.6, 1.8, -5.2, 2.3, 72, WALL), box(1.5, 4.6, 1.8, 5.2, 2.3, 72, WALL), box(13.4, 0.35, 3.4, 0, 4.75, 72, SLAB), box(3, 2.8, 3, 8.4, 1.4, 71, WALL2), box(3.5, 0.18, 3.6, 8.4, 2.9, 71, SLAB)]), solid);
  add(new THREE.BoxGeometry(1.8, 1.0, 0.06).translate(8.4, 1.7, 72.53), glow(COLOR.light, 1.1), false);
  add(new THREE.BoxGeometry(8.6, 0.07, 0.1).translate(0, 4.52, 73.4), glow(COLOR.light, 1.6), false);
  const bars = []; for (let x = 0.2; x < 4.4; x += 0.36) bars.push(box(0.09, 2.7, 0.09, x, 1.45, 0, '#3a4252'));
  const leaf = mergeGeometries([...bars, box(4.4, 0.16, 0.14, 2.2, 0.2, 0, '#3a4252'), box(4.4, 0.16, 0.14, 2.2, 2.75, 0, '#3a4252')]);
  gateLeaves = [1, -1].map((way) => { const m = add(leaf, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide })); m.scale.x = way; m.position.set(0, 0, 72); return m; });
  gateLight = [-4.42, 4.42].map((x) => add(new THREE.BoxGeometry(0.1, 2.4, 0.16).translate(x, 2.2, 72.95), glow(COLOR.alert, 1.5), false));

  // the city, far off
  const towers = []; const dots = [];
  for (let i = 0; i < 90; i += 1) {
    const a = -Math.PI / 2 + (random() - 0.5) * 2.5; const r = 330 + random() * 90; const tall = 9 + random() ** 3 * 40; const w = 5 + random() * 9;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    towers.push(matrix(x, tall / 2, z, -a, w, tall, w));
    for (let k = 0; k < tall / 5; k += 1) dots.push(x * 0.97 + (random() - 0.5) * w, random() * tall, z * 0.97);
  }
  world.add(many(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: '#2a3148' }), towers, false));
  const lights = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dots, 3));
  world.add(new THREE.Points(lights, new THREE.PointsMaterial({ color: c(COLOR.light), size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.75 })));
}

/* ---------- marks: a beam and a pool of coloured light on the villa in question ---------- */
function buildMark(world, x, z, wide = 9) {
  const uniforms = { color: { value: new THREE.Color() }, on: { value: 0 }, time: shared.time };
  const make = (geometry, alpha) => {
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 color; uniform float on, time; varying vec2 at; void main() { float a = ${alpha}; gl_FragColor = vec4(color * a * on, 1.0); ${FINISH} }`,
    }));
    mesh.position.set(x, 0, z); world.add(mesh);
  };
  make(new THREE.PlaneGeometry(wide * 2.6, wide * 2.6).rotateX(-Math.PI / 2).translate(0, 0.18, 0), 'pow(max(1.0 - length(at - 0.5) * 2.0, 0.0), 1.8) * 0.42 + smoothstep(0.03, 0.0, abs(length(at - 0.5) * 2.0 - fract(time * 0.28))) * (1.0 - fract(time * 0.28)) * 0.5');
  make(new THREE.CylinderGeometry(0.07, 0.07, 16, 6, 1, true).translate(0, 11.4, 0), 'pow(clamp(1.0 - at.y, 0.0, 1.0), 1.3) * 1.1');
  return uniforms;
}

/* ---------- cars, so the streets are alive ---------- */
const cars = Array.from({ length: 16 }, (_, i) => ({ ring: [28, 40, 52, 66][i % 4], at: random() * 6.28, speed: (i % 2 ? 1 : -1) * (1.6 + random()) }));
let carBodies; let carLights;
function moveCars(time) {
  cars.forEach((car, i) => {
    const way = Math.sign(car.speed); const r = car.ring + way * 0.75; const a = car.at + (car.speed * time) / r;
    const m = matrix(Math.cos(a) * r, 0, Math.sin(a) * r, -a + (way > 0 ? 0 : Math.PI));
    carBodies.setMatrixAt(i, m); carLights.setMatrixAt(i, m);
  });
  carBodies.instanceMatrix.needsUpdate = true; carLights.instanceMatrix.needsUpdate = true;
}

/* ---------- putting it together ---------- */
export function start(canvas, { still, onFrame }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: small, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const world = new THREE.Scene();
  world.fog = new THREE.Fog(0, 70, 430);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 1400);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${SKY} varying vec3 dir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(dir); vec3 cell = floor(d * 170.0); vec3 in_cell = fract(d * 170.0) - 0.5;
        float star = step(0.9975, hash(cell)) * smoothstep(0.34, 0.0, length(in_cell)) * smoothstep(0.05, 0.4, d.y);
        gl_FragColor = vec4(sky(d) + star * (0.12 + night * 0.9) + (hash(d * 900.0) - 0.5) * 0.006, 1.0); ${FINISH}
      }`,
  }));
  world.add(dome);
  const ambient = new THREE.HemisphereLight('#8ea3cf', '#4a3830', 1.5);
  const sun = new THREE.DirectionalLight('#ff9a6b', 3.4);
  sun.position.set(-70, 38, -105); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 1, far: 280 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
  world.add(ambient, sun);

  buildGround(world); buildVillas(world); buildPlanting(world); buildCentre(world);
  const marks = { leak: buildMark(world, places.leak.x, places.leak.z), energy: buildMark(world, places.energy.x, places.energy.z), old: buildMark(world, places.old.x, places.old.z), doors: buildMark(world, 0, -6, 14) };
  const alarm = new THREE.PointLight(COLOR.alert, 0, 26, 1.6); alarm.position.set(places.leak.x, 5, places.leak.z); world.add(alarm);

  // the wave that connects everything, seen on the ground
  const ripple = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float wave; varying vec2 at; void main() { float behind = wave - length(at);
      float a = smoothstep(0.0, 0.5, behind) * exp(-max(behind, 0.0) * 0.16) * smoothstep(80.0, 60.0, length(at)) * step(0.5, wave) * (1.0 - smoothstep(74.0, 96.0, wave));
      gl_FragColor = vec4(vec3(1.0, 0.66, 0.34) * a * 0.62, 1.0); ${FINISH} }`,
  }));
  ripple.position.y = 0.22; world.add(ripple);

  carBodies = many(mergeGeometries([box(0.85, 0.45, 2.0, 0, 0.4, 0, '#39404d'), box(0.75, 0.38, 1.0, 0, 0.8, -0.1, '#1a1f29')]), solid, cars.map(() => matrix(0, 0, 0)), false);
  carLights = many(mergeGeometries([box(0.75, 0.13, 0.05, 0, 0.42, 1.02, '#fff2d8'), box(0.75, 0.12, 0.05, 0, 0.45, -1.02, '#ff2a12')]), new THREE.MeshBasicMaterial({ vertexColors: true }), cars.map(() => matrix(0, 0, 0)), false);
  world.add(carBodies, carLights);

  let composer;
  if (!small) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(world, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.65, 0.82));
    composer.addPass(new OutputPass());
  }
  let width; let height;
  function fit() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, small ? 1.6 : 1.5);
    renderer.setPixelRatio(ratio); renderer.setSize(width, height, false);
    composer?.setPixelRatio(ratio); composer?.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = width > height ? 36 : 58;
    ready = true;
    draw();
  }
  let ready = false;

  const alertColor = c(COLOR.alert); const safeColor = c(COLOR.safe);
  const duskFog = new THREE.Color(0.20, 0.15, 0.175); const nightFog = new THREE.Color(0.014, 0.024, 0.048);
  const mix = THREE.MathUtils.lerp;
  const eye = new THREE.Vector3(); const aim = new THREE.Vector3();
  const pointer = { x: 0, y: 0, ex: 0, ey: 0 };
  if (!still && matchMedia('(hover: hover)').matches) addEventListener('pointermove', (e) => { pointer.x = e.clientX / innerWidth - 0.5; pointer.y = e.clientY / innerHeight - 0.5; }, { passive: true });

  const spot = new THREE.Vector3();
  const project = (x, y, z) => { spot.set(x, y, z).project(camera); return { x: (spot.x + 1) / 2 * width, y: (1 - spot.y) / 2 * height, seen: spot.z < 1 }; };

  let time = 0; let last = performance.now();
  function draw(now = performance.now()) {
    if (!ready) return;
    const gap = Math.min((now - last) / 1000, 0.1); last = now;
    if (!still) time += gap;
    shared.time.value = time;
    const at = {}; // the scroll story, blended into the last view
    for (const key in END) at[key] = mix(story[key], END[key], story.end);
    shared.night.value = at.night;
    shared.wave.value = story.wave;
    shared.energy.value = Math.max(story.energy, demo.energy);

    const leak = Math.max(story.leak, demo.leak); const fixed = demo.on > 0.01 ? demo.fixed : story.fixed;
    const pulse = still ? 1 : 0.8 + 0.2 * Math.sin(time * 4);
    const set = (mark, on, color) => { mark.on.value = on; mark.color.value.copy(color); };
    const leakColor = marks.leak.color.value.copy(alertColor).lerp(safeColor, fixed);
    marks.leak.on.value = leak * mix(pulse, 0.8, fixed);
    set(marks.energy, shared.energy.value * 0.7, alertColor); set(marks.old, demo.old, safeColor);
    set(marks.doors, demo.doors * 0.7, marks.doors.color.value.copy(alertColor).lerp(safeColor, demo.locked));
    shared.markColor.value[0].copy(leakColor); shared.markOn.value[0] = leak; shared.markOn.value[1] = shared.energy.value; shared.markOn.value[2] = demo.old;
    alarm.color.copy(leakColor); alarm.intensity = leak * 70 * pulse;
    doorLights.forEach((m) => m.material.color.copy(marks.doors.color.value).multiplyScalar(demo.doors * 1.8));

    gateLeaves.forEach((m, i) => { m.position.x = (i ? -1 : 1) * story.gate * 3.9; });
    gateLight.forEach((m) => m.material.color.copy(alertColor).lerp(safeColor, story.gate).multiplyScalar(1.5));
    world.fog.color.copy(duskFog).lerp(nightFog, at.night); shared.fogColor.value.copy(world.fog.color);
    ambient.intensity = mix(1.5, 0.75, at.night); sun.intensity = mix(3.4, 0.22, at.night);
    moveCars(time);

    const ease = 1 - Math.exp(-gap * 3);
    pointer.ex += (pointer.x - pointer.ex) * ease; pointer.ey += (pointer.y - pointer.ey) * ease;
    eye.set(mix(at.px, demo.px, demo.on), mix(at.py, demo.py, demo.on), mix(at.pz, demo.pz, demo.on));
    aim.set(mix(at.tx, demo.tx, demo.on), mix(at.ty, demo.ty, demo.on), mix(at.tz, demo.tz, demo.on));
    const reach = eye.distanceTo(aim) * 0.07;
    camera.position.copy(eye); camera.lookAt(aim);
    camera.translateX(pointer.ex * reach); camera.translateY(-pointer.ey * reach * 0.5); camera.lookAt(aim);
    if (camera.position.y < 1) camera.position.y = 1;
    // keep the subject clear of the words: they sit at the side on wide screens, at the bottom on tall ones
    const wide = width > height;
    camera.setViewOffset(width, height, wide ? -story.side * (1 - story.end) * width : 0, wide ? 0 : story.up * (1 - story.end) * height, width, height);
    dome.position.copy(camera.position);
    if (composer) composer.render(); else renderer.render(world, camera);
    if (renderer.shadowMap.autoUpdate) renderer.shadowMap.autoUpdate = false; // nothing that casts a shadow moves, bar the gate
    onFrame?.(project);
  }
  new ResizeObserver(fit).observe(canvas);
  return draw;
}
