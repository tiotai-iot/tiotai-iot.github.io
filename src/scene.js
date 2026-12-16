import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* A villa community at dusk. Everything is modelled here; there are no image files.
   The page moves it by changing `story` (scroll) and `demo` (clicks), then this file draws the result. */
export const story = {
  px: 12, py: 23, pz: 100, tx: 0, ty: 14, tz: 0, side: 0, up: 0,
  night: 0, wave: 0, leak: 0, fixed: 0, energy: 0, gate: 0, home: 0, end: 0,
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
/* three homes whose owners have their own controls: light on each floor (0 to 1), and the front door */
export const homes = [near(46, 62), places.leak, near(46, 118)].map((at, i) => ({ at, down: 1, up: [0, 1, 0][i], locked: [1, 1, 0][i] }));
/* where to stand to see a home from the front */
const back = innerWidth > innerHeight ? 1 : 1.2; // a tall screen needs more room
export const frontOf = ({ x, z, turn }) => ({
  px: x + (Math.sin(turn) * 13.5 + Math.cos(turn) * 6) * back, py: 7 * back, pz: z + (Math.cos(turn) * 13.5 - Math.sin(turn) * 6) * back, tx: x, ty: 1.7, tz: z,
});
const idOf = (place) => villas.indexOf(place);

/* ---------- shared shader pieces ---------- */
const shared = {
  time: { value: 0 }, night: { value: 0 }, wave: { value: 0 }, energy: { value: 0 },
  fogColor: { value: new THREE.Color() },
  markId: { value: [idOf(places.leak), idOf(places.energy), idOf(places.old)] },
  markColor: { value: [c(COLOR.alert), c(COLOR.alert), c(COLOR.safe)] },
  markOn: { value: [0, 0, 0] },
  homeOn: { value: 0 }, homeId: { value: homes.map(({ at }) => idOf(at)) }, homeGlow: { value: homes.map(() => new THREE.Vector2()) },
};
const NOISE = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;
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
  uniform float homeOn, homeId[3]; uniform vec2 homeGlow[3];
  attribute float distanceOut, before, after, villa;
  varying vec3 tint; varying float glow; varying float depth;
  void light(vec3 warm) {
    float reached = smoothstep(0.0, 7.0, wave - distanceOut);
    float front = reached * (1.0 - smoothstep(4.0, 22.0, wave - distanceOut));
    glow = mix(before, after, reached) + front * 0.9;
    tint = warm;
    for (int i = 0; i < 3; i++) if (abs(villa - homeId[i]) < 0.5) glow = mix(glow, 0.03 + 1.1 * (instanceMatrix[3].y > 1.7 ? homeGlow[i].y : homeGlow[i].x), homeOn);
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
/* Real materials are never one flat colour: this adds grain, stains and fine bumps, worked out from where the surface is. */
const SURFACES = {
  plaster: `
    if (dot(diffuseColor.rgb, vec3(0.33)) < 0.03) { // solar panels and metal stay smooth
      rough = 0.4;
    } else if (diffuseColor.g > diffuseColor.r * 1.05) { // painted green: grass
      float blade = noise(at * 26.0) * 0.6 + noise(at * 9.0) * 0.4;
      grain *= 0.45 + 0.85 * mix(0.5, blade, close) + 0.25 * (fbm(at * 0.7) - 0.5); height = blade * 0.05; rough = 1.0;
    } else if (up > 0.6) { // roofs and paving: gravel and dust
      grain *= 0.62 + 0.46 * fbm(at * 1.1) + 0.12 * (noise(at * 40.0) - 0.5) * close; height = noise(at * 40.0) * 0.003;
    } else { // walls: trowel marks, rain streaks, dirt near the ground
      float streak = noise(vec2(at.x * 5.0, at.y * 0.55)) * smoothstep(0.2, 3.0, wPos.y);
      grain *= 0.84 + 0.24 * fbm(at * 1.7) - 0.13 * streak + 0.07 * (noise(at * 48.0) - 0.5) * close;
      height = (noise(at * 22.0) + noise(at * 55.0) * 0.5) * 0.006;
    }
    grain *= mix(0.62, 1.0, smoothstep(0.0, 0.9, wPos.y + up));`,
  asphalt: 'grain *= 0.68 + 0.5 * fbm(at * 0.55) + 0.3 * (noise(at * 60.0) - 0.5) * close; rough = 0.7 + 0.5 * fbm(at * 0.9); height = noise(at * 60.0) * 0.006;',
  ground: 'grain *= 0.62 + 0.62 * fbm(at * 0.35) + 0.24 * (noise(at * 30.0) - 0.5) * close; height = fbm(at * 6.0) * 0.05;',
  sand: `float drift = at.y * 1.5 + fbm(at * 0.11) * 16.0;
    height = sin(drift) * 0.05 + fbm(at * 1.2) * 0.08; grain *= 0.72 + 0.5 * fbm(at * 0.05) + 0.05 * sin(drift) * close;`,
};
function surface(kind, options = {}) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, ...options });
  material.customProgramCacheKey = () => kind;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wPos, wNormal;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 w = vec4(transformed, 1.0); vec3 n = objectNormal;
      #ifdef USE_INSTANCING
        w = instanceMatrix * w; n = mat3(instanceMatrix) * n;
      #endif
      wPos = (modelMatrix * w).xyz; wNormal = mat3(modelMatrix) * n;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 wPos, wNormal;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 facing = abs(normalize(wNormal)); float up = facing.y;
        vec2 at = up > 0.6 ? wPos.xz : (facing.x > facing.z ? wPos.zy : wPos.xy);
        float close = 1.0 - smoothstep(14.0, 70.0, length(vViewPosition)); // fine grain only where the eye could see it
        float grain = 1.0, height = 0.0, rough = 1.0;
        ${SURFACES[kind]}
        diffuseColor.rgb *= grain;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= rough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        normal = normalize(abs(det) * normal - sign(det) * (dFdx(height) * r1 + dFdy(height) * r2) * ${kind === 'sand' ? '1.0' : 'close'});`);
  };
  return material;
}
const solid = surface('plaster', { vertexColors: true });

/* ---------- villas ---------- */
const WALL = '#d8cdbf'; const WALL2 = '#a89a8b'; const SLAB = '#e0d8cc'; const WOOD = '#5b3d2b'; const LAWN = '#3d5230'; const PAVE = '#857a6e'; const DARK = '#25262a';
const WINDOWS = [
  [[-1.5, 2.25, 1.83, 0.9, 1.0, 0], [-0.1, 2.25, 1.83, 1.1, 1.0, 0], [-0.9, 0.85, 1.83, 1.9, 1.2, 0], [2.0, 0.85, 1.73, 1.5, 1.05, 0],
    [-1.3, 2.2, -1.83, 1.0, 0.9, 0], [0.1, 2.2, -1.83, 0.8, 0.9, 0], [-0.5, 0.9, -1.83, 1.2, 1.0, 0], [2.0, 0.9, -1.33, 1.3, 0.8, 0],
    [-2.33, 2.2, 0.4, 1.3, 0.9, 1], [3.13, 0.9, 0.2, 1.4, 0.9, 1], [0.93, 2.35, 0.5, 1.2, 0.9, 1]],
  [[-1.6, 0.9, 1.63, 2.0, 1.25, 0], [1.3, 2.4, 1.93, 2.0, 1.15, 0], [1.3, 0.85, 1.6, 1.4, 1.1, 0],
    [-1.6, 0.95, -1.63, 1.4, 0.9, 0], [1.2, 2.35, -1.63, 1.6, 0.95, 0], [1.2, 0.9, -1.63, 1.0, 0.9, 0],
    [2.83, 2.35, 0.2, 1.8, 0.95, 1], [2.83, 0.9, 0.0, 1.1, 0.9, 1], [-3.03, 0.95, 0.1, 1.5, 0.9, 1], [-0.23, 2.5, 0.2, 1.4, 0.8, 1]],
];
const garden = () => [
  box(7.2, 0.06, 7.6, 0.2, 0.03, 0.4, LAWN), box(1.5, 0.08, 2.6, 0.6, 0.05, 3.0, PAVE), box(2.6, 0.07, 1.7, -1.8, 0.05, 3.1, PAVE),
  box(7.4, 0.9, 0.14, 0.2, 0.45, -3.4, WALL2), box(0.14, 0.9, 7.6, -3.45, 0.45, 0.4, WALL2), box(0.14, 0.9, 7.6, 3.85, 0.45, 0.4, WALL2),
  box(2.4, 0.9, 0.14, -2.3, 0.45, 4.2, WALL2), box(2.2, 0.9, 0.14, 2.8, 0.45, 4.2, WALL2),
  ...[-1.1, 1.7].map((x) => box(0.26, 1.15, 0.26, x, 0.57, 4.2, SLAB)),
];
/* a flat roof behind a low wall, as Gulf villas have */
const roof = (w, d, x, y, z) => [
  box(w, 0.1, d, x, y, z, SLAB), box(w, 0.3, 0.1, x, y + 0.15, z - d / 2 + 0.05, SLAB), box(w, 0.3, 0.1, x, y + 0.15, z + d / 2 - 0.05, SLAB),
  box(0.1, 0.3, d, x - w / 2 + 0.05, y + 0.15, z, SLAB), box(0.1, 0.3, d, x + w / 2 - 0.05, y + 0.15, z, SLAB),
];
const cooler = (x, y, z) => [box(0.62, 0.42, 0.5, x, y + 0.26, z, '#b9bab8'), box(0.4, 0.03, 0.4, x, y + 0.485, z, DARK)];
const tank = (x, y, z) => paint(new THREE.CylinderGeometry(0.3, 0.3, 0.62, 14).translate(x, y + 0.36, z), '#d9d4ca');
const slats = (x, y, z, w, d) => Array.from({ length: 9 }, (_, i) => box(0.06, 0.1, d, x - w / 2 + (i / 8) * w, y, z, WOOD));
/* a frame standing proud of the wall, so each window sits in a real opening */
const frames = (kind) => WINDOWS[kind].flatMap(([x, y, z, w, h, sideways]) => [
  [w + 0.16, 0.08, 0, h / 2 + 0.04], [w + 0.22, 0.07, 0, -h / 2 - 0.035], [0.08, h, -w / 2 - 0.04, 0], [0.08, h, w / 2 + 0.04, 0],
].map(([fw, fh, fx, fy]) => {
  const bar = new THREE.BoxGeometry(fw, fh, 0.2).translate(fx, fy, 0);
  if (sideways) bar.rotateY(Math.PI / 2);
  return paint(bar.translate(x, y, z), '#4a4038');
}));
const villaShapes = [
  mergeGeometries([...garden(), ...frames(0),
    box(3.2, 3.0, 3.6, -0.7, 1.5, 0, WALL), box(2.2, 1.7, 3.0, 2.0, 0.85, 0.2, WALL2), box(1.0, 3.7, 1.2, -1.9, 1.85, -1.2, WALL2),
    ...roof(3.4, 3.8, -0.7, 3.02, 0), ...roof(2.3, 3.2, 2.1, 1.74, 0.2), ...roof(1.15, 1.35, -1.9, 3.72, -1.2), box(2.2, 0.09, 1.0, -0.8, 1.62, 2.25, SLAB),
    box(0.72, 1.4, 0.06, 0.45, 0.7, 1.82, WOOD), ...cooler(0.1, 3.05, -1.1), ...cooler(0.1, 3.05, -0.3), tank(-0.8, 3.05, -1.3), ...cooler(2.5, 1.78, -0.8)]),
  mergeGeometries([...garden(), ...frames(1),
    box(5.8, 1.75, 3.2, -0.1, 0.87, 0, WALL2), box(3.0, 1.55, 3.5, 1.3, 2.52, 0.15, WALL),
    ...roof(3.2, 3.7, 1.3, 3.33, 0.15), ...roof(2.9, 3.4, -1.65, 1.78, 0),
    box(0.1, 1.8, 0.1, -2.95, 0.9, 2.7, WOOD), box(0.1, 1.8, 0.1, -0.25, 0.9, 2.7, WOOD), box(2.9, 0.1, 0.1, -1.6, 1.8, 2.7, WOOD), ...slats(-1.6, 1.88, 2.2, 2.8, 1.3),
    box(0.72, 1.4, 0.06, 0.2, 0.7, 1.62, WOOD), ...cooler(2.2, 3.36, -0.9), ...cooler(1.4, 3.36, -0.9), tank(0.4, 3.36, -0.9),
    paint(new THREE.BoxGeometry(1.7, 0.04, 1.0).rotateX(0.3).translate(1.4, 3.62, 0.8), '#131c33'), paint(new THREE.BoxGeometry(1.7, 0.04, 1.0).rotateX(0.3).translate(-1.7, 2.05, -0.6), '#131c33')]),
];
const TONES = ['#ffffff', '#f3e6d4', '#e6d3bd', '#f5efe8', '#d9c9b8'].map(c);
function buildVillas(world) {
  villaShapes.forEach((shape, kind) => {
    const homes = many(shape, solid, villas.filter((v) => v.kind === kind).map((v) => matrix(v.x, 0, v.z, v.turn)));
    for (let i = 0; i < homes.count; i += 1) homes.setColorAt(i, TONES[Math.floor(random() * TONES.length)]);
    world.add(homes);
  });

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
  // the clubhouse has the same glass
  const hall = (x, y, z, w, h) => { panes.push(matrix(x, y, z, 0, w, h, 0.05)); info.distanceOut.push(0); info.villa.push(-1); info.before.push(0.6 + random() * 0.25); info.after.push(0.7 + random() * 0.3); };
  for (let x = -7; x <= 7; x += 2) hall(x, 1.5, -7.96, 1.8, 2.5);
  for (let x = 0.5; x <= 4.5; x += 2) hall(x, 4.5, -8.78, 1.9, 1.1);
  const attach = (geometry, data) => {
    Object.entries(data).forEach(([name, values]) => geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), 1)));
    return geometry;
  };
  const litMaterial = (vertex, fragment, more = {}, extra = '') => new THREE.ShaderMaterial({
    uniforms: shared, vertexShader: `${LIT}\n${extra}\nvarying vec2 at;\nvoid main() { at = uv; ${vertex} }`,
    fragmentShader: `${SKY}\n${extra}\nuniform vec3 fogColor; varying vec3 tint; varying float glow; varying float depth; varying vec2 at;\nvoid main() { ${fragment} ${FINISH} }`, ...more,
  });
  const place = 'vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); depth = -p.z; gl_Position = projectionMatrix * p;';

  // behind each pane is a small lit room, traced along the line of sight, with curtains; the glass itself mirrors the sky
  world.add(many(attach(new THREE.BoxGeometry(), info), litMaterial(
    `light(vec3(1.0, 0.52, 0.2)); ${place}
     mat4 whole = modelMatrix * instanceMatrix;
     size = vec2(length(whole[0].xyz), length(whole[1].xyz)); spot = position.xy * size;
     vec3 from = (inverse(whole) * vec4(cameraPosition, 1.0)).xyz;
     ray = (position - from) * vec3(size, length(whole[2].xyz));
     chance = fract(sin(dot(whole[3].xyz, vec3(12.9, 78.2, 37.7))) * 4375.5);
     sight = (whole * vec4(position, 1.0)).xyz - cameraPosition; facing = normalize(whole[2].xyz); flatSide = abs(normal.z);`,
    `vec3 r = normalize(ray); vec2 room = size * 0.5 + vec2(0.7, 0.25); float deep = 2.4;
     vec3 reach = (vec3(room, deep) * sign(r) - vec3(spot, 0.0)) / (r + sign(r) * 1e-4);
     float far = min(reach.x, min(reach.y, reach.z)); vec3 hit = vec3(spot, 0.0) + r * far; hit.z = abs(hit.z);
     vec3 wall = mix(vec3(0.95, 0.86, 0.74), vec3(0.72, 0.8, 0.82), step(0.7, chance));
     if (far == reach.y) wall = r.y < 0.0 ? vec3(0.42, 0.27, 0.17) : vec3(1.0);
     if (far == reach.z) {
       vec2 q = hit.xy / room;
       if (abs(q.x - 0.35 + chance) < 0.28 && q.y > -0.05 && q.y < 0.5) wall *= vec3(0.35, 0.42, 0.5); // a picture
       if (abs(q.x + 0.4 - chance * 0.8) < 0.5 && q.y < -0.35) wall = vec3(0.2, 0.15, 0.13) * (0.8 + chance); // a sofa
     }
     vec3 away = hit - vec3((chance - 0.5) * room.x, room.y - 0.35, deep * 0.55);
     vec3 inside = wall * (0.22 + 1.15 / (0.55 + dot(away, away)));
     float drawn = (0.5 - 0.06 - 0.24 * fract(chance * 7.3)) * size.x;
     float cloth = smoothstep(drawn - 0.02, drawn + 0.02, abs(spot.x));
     inside = mix(inside, vec3(0.8, 0.7, 0.6) * (0.5 + 0.22 * sin(spot.x * 70.0)), cloth);
     float shine = 0.07 + 0.93 * pow(1.0 - abs(dot(normalize(sight), facing)), 5.0);
     vec3 mirrored = sky(reflect(normalize(sight), facing)) * 1.1;
     vec3 color = mix(inside * mix(tint, vec3(1.0, 0.72, 0.45), 0.25) * glow * 1.75, mirrored, shine) + mirrored * 0.10;
     vec2 edge = size * 0.5 - abs(spot); float bar = min(min(edge.x, edge.y) - 0.035, size.x > 1.2 ? abs(spot.x) - 0.02 : 1.0);
     color = mix(vec3(0.016, 0.014, 0.014), color, smoothstep(0.0, 0.012, bar) * step(0.5, flatSide));
     gl_FragColor = vec4(mix(color, fogColor, smoothstep(110.0, 420.0, depth) * 0.6), 1.0);`,
    {}, `varying vec2 size, spot; varying vec3 ray, sight, facing; varying float chance, flatSide;`,
  ), panes, false));

  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const each = (f) => villas.map(f);
  const perVilla = (before, after) => ({
    distanceOut: each((v) => Math.hypot(v.x, v.z)), before: each(() => before), after: each(() => after * (0.7 + random() * 0.5)), villa: each((_, id) => id),
  });
  // soft dark where each house meets the ground
  world.add(many(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 at; void main() { vec2 q = max(abs(at - 0.5) - 0.3, 0.0) / 0.2; gl_FragColor = vec4(0.01, 0.01, 0.015, 0.72 * pow(1.0 - min(length(q), 1.0), 1.6)); }',
  }), villas.flatMap((v) => { const at = matrix(v.x, 0, v.z, v.turn); return [at.clone().multiply(matrix(0.2, 0.1, 0, 0, 8.6, 1, 6)), at.multiply(matrix(0.2, 0.065, 0.4, 0, 10.5, 1, 10.8))]; }), false));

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
/* leaves are drawn once on a small canvas, then used as cut-outs */
function drawn(width, height, paintLeaves) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  paintLeaves(canvas.getContext('2d'));
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.32, alphaToCoverage: !small, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.7 });
}
const frondLeaf = () => drawn(128, 512, (g) => {
  for (let y = 6; y < 500; y += 5) for (const way of [-1, 1]) {
    const t = y / 512; const reach = 60 * Math.sin(Math.min(1, t * 1.5 + 0.22) * Math.PI * 0.62) * (1 - t ** 5 * 0.75);
    g.strokeStyle = `hsl(${86 + random() * 22} ${26 + random() * 14}% ${24 + random() * 16}%)`; g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(64, 512 - y); g.quadraticCurveTo(64 + way * reach * 0.6, 512 - y - 16, 64 + way * reach, 512 - y - 22 - random() * 14); g.stroke();
  }
  g.strokeStyle = '#8a8455'; g.lineWidth = 5; g.beginPath(); g.moveTo(64, 512); g.lineTo(64, 14); g.stroke();
});
const bushLeaf = () => drawn(256, 256, (g) => {
  for (let i = 0; i < 520; i += 1) {
    const a = random() * 6.28; const r = Math.sqrt(random()) * 112;
    g.fillStyle = `hsl(${82 + random() * 34} ${24 + random() * 18}% ${15 + random() * 22}%)`;
    g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 9, 4, random() * 6.28, 0, 6.28); g.fill();
  }
});
function palmTrunk() {
  const trunk = new THREE.CylinderGeometry(0.11, 0.19, 5, 9, 26).translate(0, 2.5, 0);
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i += 1) { // ridges left by old fronds, and a slight lean
    const y = p.getY(i); const ridge = 1 + 0.16 * (Math.round(y / 5 * 26) % 2);
    p.setX(i, p.getX(i) * ridge + (y / 5) ** 2 * 0.5); p.setZ(i, p.getZ(i) * ridge);
  }
  trunk.computeVertexNormals();
  return paint(trunk, '#6f5b49');
}
function palmCrown() {
  const parts = []; const count = small ? 18 : 26;
  for (let i = 0; i < count; i += 1) {
    const age = i / count; const length = 2.2 + random() * 0.5; // young fronds stand up, old ones hang
    const frond = new THREE.PlaneGeometry(0.95, length, 2, 7).translate(0, length / 2, 0);
    const q = frond.attributes.position;
    for (let k = 0; k < q.count; k += 1) {
      const s = q.getY(k) / length; const x = q.getX(k);
      const rise = 1.5 - age * 1.55; const bend = rise * s - s * s * (0.75 + age * 0.35);
      q.setXYZ(k, x, bend * length * 0.75 - Math.abs(x) * 0.55, length * s * (0.55 + age * 0.42 - s * 0.05));
    }
    frond.computeVertexNormals();
    parts.push(frond.rotateY(i * 2.4).translate(0.5, 4.95, 0));
  }
  return mergeGeometries(parts);
}
function bushShape() {
  const parts = [];
  for (let i = 0; i < 15; i += 1) {
    const leaf = new THREE.PlaneGeometry(1.15, 1.15).rotateX(random() * 3).rotateY(random() * 6.28);
    const out = new THREE.Vector3(random() - 0.5, random() * 0.8 - 0.2, random() - 0.5).normalize().multiplyScalar(0.48);
    parts.push(leaf.translate(out.x, out.y + 0.5, out.z));
  }
  const bush = mergeGeometries(parts); const p = bush.attributes.position;
  bush.attributes.normal.array.set(Array.from({ length: p.count }, (_, i) => new THREE.Vector3(p.getX(i), p.getY(i) + 0.1, p.getZ(i)).normalize().toArray()).flat()); // lit as one round mass
  return bush;
}
function buildPlanting(world) {
  const palms = []; const lamps = []; const free = (x, z, near = 4.9) => villas.every((v) => Math.hypot(v.x - x, v.z - z) > near);
  for (let z = 20; z < 66; z += 7) for (const x of [-5.6, 5.6]) palms.push([x, z, 1.15]);
  for (let i = 0; i < 18; i += 1) { const a = (i / 18) * Math.PI * 2; palms.push([Math.cos(a) * 13.6, 2 + Math.sin(a) * 12.4, 0.95]); }
  for (let tries = 0; palms.length < (small ? 170 : 300) && tries < 4000; tries += 1) {
    const a = random() * Math.PI * 2; const r = 17 + random() * 51;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const onRoad = [28, 40, 52].some((road) => Math.abs(r - road) < 2.1);
    if (free(x, z) && !onRoad && !(Math.abs(x) < 7.5 && z > 0)) palms.push([x, z, 0.6 + random() * 0.5]);
  }
  const standing = palms.filter(([x, z]) => !(Math.abs(x) < 8 && ((z < -5 && z > -16) || (z > 9 && z < 17)))).map(([x, z, s]) => matrix(x, 0, z, random() * 6, s));
  const leafy = (geometry, material, at) => { const mesh = many(geometry, material, at); world.add(mesh); return mesh; };
  world.add(many(palmTrunk(), solid, standing)); leafy(palmCrown(), frondLeaf(), standing);

  // shrubs along the garden walls, and a hedge round the lake
  const bushes = [];
  villas.forEach((v) => [[-2.95, 3.7], [3.3, 3.65], [3.3, -2.8], [-2.9, -2.8], [2.5, 3.7], [3.35, 2.6]].forEach(([x, z]) => {
    if (random() > 0.2) bushes.push(matrix(v.x, 0, v.z, v.turn).multiply(matrix(x, -0.05, z, random() * 6, 0.65 + random() * 0.7, 0.7 + random() * 0.9, 0.65 + random() * 0.7)));
  }));
  for (let i = 0; i < 110; i += 1) { const a = (i / 110) * 6.28; if (Math.sin(a) > -0.45) bushes.push(matrix(Math.cos(a) * 15.6, 0, Math.sin(a) * 15.6, random() * 6, 0.9 + random() * 0.5, 0.6 + random() * 0.4, 0.9 + random() * 0.5)); }
  leafy(bushShape(), bushLeaf(), bushes).name = 'shrubs';

  for (let z = 17; z < 66; z += 7) for (const x of [-4.2, 4.2]) lamps.push([x, z]);
  [28, 40, 52].forEach((r) => {
    const count = Math.round(r * 0.55);
    for (let i = 0; i < count; i += 1) { const a = (i / count) * Math.PI * 2 + 0.2; if (Math.abs(Math.cos(a) * r) > 6 || Math.sin(a) < 0) lamps.push([Math.cos(a) * (r + 1.9), Math.sin(a) * (r + 1.9)]); }
  });
  for (let i = lamps.length - 1; i >= 0; i -= 1) if (!free(lamps[i][0], lamps[i][1], 4.3)) lamps.splice(i, 1);
  world.add(many(new THREE.CylinderGeometry(0.035, 0.05, 2.6, 5).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: '#23272f' }), lamps.map(([x, z]) => matrix(x, 0, z)), false));
  world.add(many(new THREE.SphereGeometry(0.13, 8, 6).translate(0, 2.65, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.7, 0.85) }), lamps.map(([x, z]) => matrix(x, 0, z)), false));
  const spill = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 at; void main() { float a = pow(max(1.0 - length(at - 0.5) * 2.0, 0.0), 2.4); gl_FragColor = vec4(vec3(1.0, 0.62, 0.3) * a * 0.5, 1.0); ${FINISH} }`,
  });
  world.add(many(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), spill, lamps.map(([x, z]) => matrix(x, 0.14, z)), false));
}
function buildGround(world) {
  const flat = (geometry, hex, y, kind) => {
    const mesh = new THREE.Mesh(geometry.rotateX(-Math.PI / 2), surface(kind, { color: hex }));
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
  flat(dunes, '#b08c6c', 0, 'sand');
  flat(new THREE.CircleGeometry(73, 96), '#8d7a66', 0.0, 'ground');
  [28, 40, 52, 66].forEach((r) => { flat(new THREE.RingGeometry(r - 2.3, r + 2.3, 128), '#9b9186', 0.035, 'ground'); flat(new THREE.RingGeometry(r - 1.7, r + 1.7, 128), '#3a3b3e', 0.05, 'asphalt'); });
  flat(new THREE.PlaneGeometry(9.4, 55).translate(0, -44.5, 0), '#9b9186', 0.055, 'ground');
  flat(new THREE.PlaneGeometry(7, 200).translate(0, -115, 0), '#3a3b3e', 0.07, 'asphalt');
  for (let z = 22; z < 205; z += 4) flat(new THREE.PlaneGeometry(0.14, 1.9).translate(0, -z, 0), '#cfc6b6', 0.085, 'asphalt');
  flat(new THREE.CircleGeometry(16.5, 72), '#a3927f', 0.09, 'ground');
  flat(new THREE.RingGeometry(12.4, 16.2, 72), '#3d5230', 0.1, 'ground');
  flat(new THREE.CircleGeometry(11.5, 96).scale(1, 0.83, 1).translate(0, -2.4, 0), '#c9bcaa', 0.12, 'ground');
}

/* ---------- clubhouse, lake, gate, skyline ---------- */
let gateLeaves; let gateLight; let doorLights;
function buildCentre(world) {
  const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: c(hex).multiplyScalar(k) });
  const add = (geometry, material, shadows = true) => { const m = new THREE.Mesh(geometry, material); m.castShadow = shadows; m.receiveShadow = shadows; world.add(m); return m; };
  const columns = []; for (let x = -8; x <= 8; x += 2) columns.push(box(0.2, 3.4, 0.2, x, 1.7, -6.3, SLAB));
  add(mergeGeometries([box(17, 3.2, 5, 0, 1.6, -10.5, WALL2), box(19, 0.28, 8, 0, 3.5, -9.2, SLAB), box(7, 1.9, 3.6, 2.5, 4.5, -10.6, WALL), box(7.6, 0.2, 4.4, 2.5, 5.5, -10.5, SLAB), box(18, 0.2, 3, 0, 0.12, -6.8, PAVE), ...columns]), solid);
  doorLights = [-6, -2, 2, 6].map((x) => add(new THREE.BoxGeometry(1.5, 0.14, 0.14).translate(x, 3.05, -6.1), glow(COLOR.safe, 0), false));

  // the lake mirrors what stands around it, broken up by small ripples
  const water = new Reflector(new THREE.CircleGeometry(11, 96).scale(1, 0.82, 1), {
    textureWidth: small ? 384 : 1024, textureHeight: small ? 384 : 1024, multisample: small ? 0 : 4, clipBias: 0.003,
    shader: {
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, night: { value: 0 } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 mirror; varying vec3 at; void main() { mirror = textureMatrix * vec4(position, 1.0); at = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${NOISE} uniform sampler2D tDiffuse; uniform float time, night; varying vec4 mirror; varying vec3 at;
        float swell(vec2 p) { return fbm(p * vec2(0.9, 1.7) + time * vec2(0.10, 0.16)) + 0.5 * fbm(p * vec2(2.6, 4.4) - time * vec2(0.22, 0.12)); }
        void main() {
          float here = swell(at.xz); vec2 slope = vec2(swell(at.xz + vec2(0.06, 0.0)) - here, swell(at.xz + vec2(0.0, 0.06)) - here) / 0.06;
          vec3 ray = normalize(at - cameraPosition); float far = length(at - cameraPosition);
          vec3 seen = texture2D(tDiffuse, clamp(mirror.xy / mirror.w + slope * vec2(0.012, 0.034) / (1.0 + far * 0.02), 0.002, 0.998)).rgb;
          float shine = 0.05 + 0.95 * pow(1.0 - clamp(-ray.y + slope.y * 0.05, 0.0, 1.0), 4.0);
          float shore = smoothstep(0.72, 1.0, length((at.xz - vec2(0.0, 2.4)) / vec2(11.0, 9.02)));
          vec3 deep = mix(vec3(0.006, 0.055, 0.07), vec3(0.03, 0.15, 0.16), shore) * (0.8 + 0.5 * here) * mix(1.0, 0.5, night);
          gl_FragColor = vec4(mix(deep, seen, shine), 1.0); ${FINISH}
        }`,
    },
  });
  // the reflection is the costly part: every other frame is enough, and shrubs would not show in it
  const reflect = water.onBeforeRender.bind(water); let turn = 0;
  water.onBeforeRender = (...args) => {
    turn += 1; if (turn % 2 === 0) return;
    const shrubs = world.getObjectByName('shrubs'); shrubs.visible = false; reflect(...args); shrubs.visible = true;
  };
  water.material.uniforms.time = shared.time; water.material.uniforms.night = shared.night;
  water.rotation.x = -Math.PI / 2; water.position.set(0, 0.16, 2.4); world.add(water);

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

  // the city, far off: each face is a grid of windows, some lit, sinking into haze
  const towers = [];
  for (let i = 0; i < 110; i += 1) {
    const a = -Math.PI / 2 + (random() - 0.5) * 2.6; const r = 330 + random() * 120; const tall = 8 + random() ** 3 * 44; const w = 4 + random() * 7;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r]; const turn = -a + (random() - 0.5);
    towers.push(matrix(x, tall / 2, z, turn, w, tall, w * 0.8));
    if (tall > 20) towers.push(matrix(x, tall + 2, z, turn, w * 0.55, 4, w * 0.5), matrix(x, tall + 6, z, turn, 0.35, 6, 0.35));
  }
  world.add(many(new THREE.BoxGeometry(), new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: 'varying vec3 at, big; varying float side; void main() { big = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), instanceMatrix[3].x); at = (instanceMatrix * vec4(position, 1.0)).xyz; side = dot(normalize(mat3(instanceMatrix) * normal), normalize(vec3(-0.6, 0.0, 0.5))); vec2 u = uv; at.x = u.x * big.x; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `${NOISE} ${SKY} varying vec3 at, big; varying float side; uniform vec3 fogColor;
      void main() {
        vec2 cell = vec2(at.x / 0.9, at.y / 1.15); vec2 f = fract(cell); float lit = step(mix(0.80, 0.66, night), hash(floor(cell) + big.z));
        vec3 wall = mix(vec3(0.055, 0.062, 0.09), vec3(0.016, 0.022, 0.04), night) * (1.0 + 0.5 * side);
        wall += vec3(1.0, 0.62, 0.3) * lit * step(0.2, f.x) * step(f.x, 0.8) * step(0.3, f.y) * step(f.y, 0.75) * 0.42 * step(1.0, big.x);
        float haze = mix(0.8, 0.34, smoothstep(0.0, 34.0, at.y));
        gl_FragColor = vec4(mix(wall, fogColor * 1.05, haze), 1.0); ${FINISH}
      }`,
  }), towers, false));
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
const carPaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.35 });
function carShape() {
  const side = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const solidOf = (points, width, hex) => paint(new THREE.ExtrudeGeometry(side(points), { depth: width, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -width / 2).rotateY(-Math.PI / 2), hex);
  const wheel = (x, z) => paint(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 14).rotateZ(Math.PI / 2).translate(x, 0.2, z), '#0d0d0f');
  return mergeGeometries([
    solidOf([[-1.05, 0.2], [1.05, 0.2], [1.08, 0.42], [0.55, 0.52], [-0.95, 0.56], [-1.08, 0.46]], 0.78, '#ffffff'),
    solidOf([[0.5, 0.52], [0.12, 0.82], [-0.55, 0.84], [-0.9, 0.56]], 0.64, '#11151b'),
    solidOf([[0.06, 0.84], [-0.5, 0.86], [-0.5, 0.88], [0.04, 0.87]], 0.6, '#ffffff'),
    wheel(-0.42, 0.66), wheel(0.42, 0.66), wheel(-0.42, -0.66), wheel(0.42, -0.66),
  ].map((g) => { g.deleteAttribute('uv'); return g; }));
}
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
    fragmentShader: `${SKY} ${NOISE} uniform float time; varying vec3 dir;
      void main() {
        vec3 d = normalize(dir); vec3 color = sky(d);
        // high thin cloud, lit from below where the sun went down
        vec2 up = d.xz / (max(d.y, 0.0) + 0.16);
        float cloud = smoothstep(0.46, 0.86, fbm(vec2(up.x * 0.55 + up.y * 0.18, up.y * 1.5) + 3.0 + time * 0.004)) * smoothstep(0.02, 0.16, d.y) * smoothstep(0.95, 0.3, d.y);
        float west = pow(max(dot(normalize(d), normalize(vec3(-0.45, 0.12, -1.0))), 0.0), 4.0);
        color = mix(color, mix(vec3(0.13, 0.12, 0.19), vec3(0.92, 0.40, 0.27), west), cloud * 0.62 * (1.0 - night * 0.93));
        vec3 q = d * 170.0; vec3 cell = floor(q); vec3 inside = fract(q) - 0.5;
        float star = step(0.9975, hash(cell.xy + cell.z * 7.31)) * smoothstep(0.34, 0.0, length(inside)) * smoothstep(0.05, 0.4, d.y) * (1.0 - cloud);
        gl_FragColor = vec4(color + star * (0.12 + night * 0.9) + (hash(gl_FragCoord.xy) - 0.5) * 0.006, 1.0); ${FINISH}
      }`,
  }));
  dome.renderOrder = 1; // last, so it only fills what is left open
  world.add(dome);
  const ambient = new THREE.HemisphereLight('#8ea3cf', '#6a4c3a', 0.4);
  const sun = new THREE.DirectionalLight('#ffa878', 2.6);
  sun.position.set(-70, 38, -105); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 1, far: 280 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
  world.add(ambient, sun);
  // everything is lit by this same sky
  const skyOnly = new THREE.Scene(); skyOnly.add(dome.clone());
  world.environment = new THREE.PMREMGenerator(renderer).fromScene(skyOnly, 0, 1, 1200).texture;

  buildGround(world); buildVillas(world); buildPlanting(world); buildCentre(world);
  const marks = { leak: buildMark(world, places.leak.x, places.leak.z), energy: buildMark(world, places.energy.x, places.energy.z), old: buildMark(world, places.old.x, places.old.z), doors: buildMark(world, 0, -6, 14) };
  // a small lamp over each owner's front door: green when locked, amber when not
  const porches = homes.map(({ at }) => {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.08), new THREE.MeshBasicMaterial());
    lamp.applyMatrix4(matrix(at.x, 0, at.z, at.turn).multiply(at.kind ? matrix(0.2, 1.48, 1.66) : matrix(0.45, 1.48, 1.86)));
    world.add(lamp); return lamp;
  });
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

  carBodies = many(carShape(), carPaint, cars.map(() => matrix(0, 0, 0)), false);
  const parked = many(carShape(), carPaint, villas.filter((v, i) => i % 3 === 1).map((v) => matrix(v.x, 0.06, v.z, v.turn).multiply(matrix(2.2, 0, 5.1, Math.PI / 2))));
  [carBodies, parked].forEach((mesh) => { for (let i = 0; i < mesh.count; i += 1) mesh.setColorAt(i, c(['#e9e9e6', '#20242b', '#8d9299', '#5c1f1c', '#d8d2c6', '#27384f'][i % 6])); });
  world.add(parked);
  carLights = many(mergeGeometries([box(0.75, 0.13, 0.05, 0, 0.42, 1.02, '#fff2d8'), box(0.75, 0.12, 0.05, 0, 0.45, -1.02, '#ff2a12')]), new THREE.MeshBasicMaterial({ vertexColors: true }), cars.map(() => matrix(0, 0, 0)), false);
  world.add(carBodies, carLights);

  let composer;
  if (!small) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(world, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.6, 0.9);
    const full = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => full(Math.ceil(w / 2), Math.ceil(h / 2)); // it is soft, so half size is enough
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  let width; let height;
  function fit() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, [small ? 1.6 : 1.35, 1.1, 0.85][slow]);
    renderer.setPixelRatio(ratio); renderer.setSize(width, height, false);
    composer?.setPixelRatio(ratio); composer?.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = width > height ? 36 : 58;
    ready = true;
    draw();
  }
  let ready = false;

  /* a slower computer gets a simpler picture rather than a jerky one */
  let slow = 0; let counted = 0; let spent = 0;
  function watchSpeed(gap) {
    if (still || slow > 1 || gap >= 0.1) return; // 0.1 means the tab was asleep
    counted += 1; spent += gap;
    if (counted < 90) return;
    if (spent / counted > 0.024) { slow += 1; fit(); }
    counted = 0; spent = 0;
  }

  const alertColor = c(COLOR.alert); const safeColor = c(COLOR.safe); const openColor = c(COLOR.light);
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
    watchSpeed(gap);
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

    shared.homeOn.value = story.home;
    homes.forEach(({ down, up, locked }, i) => {
      shared.homeGlow.value[i].set(down, up);
      porches[i].visible = story.home > 0.5; porches[i].material.color.copy(openColor).lerp(safeColor, locked).multiplyScalar(1.6);
    });
    gateLeaves.forEach((m, i) => { m.position.x = (i ? -1 : 1) * story.gate * 3.9; });
    gateLight.forEach((m) => m.material.color.copy(alertColor).lerp(safeColor, story.gate).multiplyScalar(1.5));
    world.fog.color.copy(duskFog).lerp(nightFog, at.night); shared.fogColor.value.copy(world.fog.color);
    ambient.intensity = mix(0.4, 0.3, at.night); world.environmentIntensity = mix(1.25, 0.34, at.night); sun.intensity = mix(2.6, 0.22, at.night);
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
