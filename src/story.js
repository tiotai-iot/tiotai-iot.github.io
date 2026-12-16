import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { demo, frontOf, homes, places, start, story } from './scene.js';

gsap.registerPlugin(ScrollTrigger);
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => gsap.utils.toArray(selector);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- the 3D community; without WebGL the page still reads, on a plain sky ---------- */
let draw = () => {};
const tags = [['#tag-leak', places.leak, 6.5], ['#tag-energy', places.energy, 21], ['#tag-home', homes[0].at, 4.6]].map(([id, at, height]) => ({ el: $(id), at, height }));
try {
  draw = start($('#world'), {
    still,
    onFrame: (project) => tags.forEach(({ el, at, height }) => {
      const { x, y } = project(at.x, height, at.z);
      // a label never leaves the screen or slides under the menu
      const left = Math.min(x, innerWidth - el.offsetWidth - 28);
      el.style.transform = `translate(${left.toFixed(1)}px, ${Math.max(y, 156).toFixed(1)}px)`;
    }),
  });
  document.documentElement.classList.add('has-world');
} catch (err) {
  console.warn('3D view is not available here', err);
}

/* ---------- the story: one timeline, measured in percent of the screen's height ---------- */
const scenes = $$('.scene');
const tl = gsap.timeline({ paused: true, defaults: { ease: 'none', duration: 25 } });
const fly = (from, to, view) => tl.to(story, { ...view, duration: to - from, ease: 'power2.inOut' }, from);
const { leak, energy } = places;

fly(0, 110, { pz: 86, py: 20 });
fly(110, 190, { px: -24, py: 15, pz: 74, tx: 4, ty: 8, tz: 0, up: 0.12 });
fly(190, 400, { px: -10, pz: 70 });
fly(400, 530, { px: 0, py: 98, pz: 60, tx: 0, ty: 0, tz: 4, side: -0.2, up: 0.2 });
tl.to(story, { wave: 104, duration: 110, ease: 'power1.in' }, 480);
fly(565, 625, { px: leak.x + 12, py: 11, pz: leak.z + 20, tx: leak.x, ty: 1.5, tz: leak.z, side: 0.2, up: 0.24 });
tl.to(story, { leak: 1 }, 640).to(story, { fixed: 1 }, 765).to(story, { leak: 0 }, 870);
fly(860, 925, { px: -74, py: 41, pz: 50, tx: 0, ty: 4, tz: 2, side: 0.1, up: 0.2 });
tl.to(story, { energy: 1, duration: 55, ease: 'power2.out' }, 905).to(story, { energy: 0 }, 1065);
fly(1050, 1115, { px: 2, py: 4.4, pz: 22, tx: 0, ty: 4, tz: -8, side: 0, up: 0.2 });
fly(1230, 1295, { px: -5, py: 2.7, pz: 95, tx: 0, ty: 3.4, tz: 70, side: 0.2, up: 0.2 });
fly(1450, 1520, { px: -46, py: 34, pz: 82, tx: 0, ty: 1, tz: 0, side: 0.2, up: 0.2 });
fly(1620, 1690, { ...frontOf(homes[0].at), side: 0.2, up: 0.31 });
tl.to(story, { night: 0.7, home: 1, duration: 60 }, 1625);
tl.fromTo('.shade', { '--in': 0 }, { '--in': 1, duration: 70 }, 100);
tl.set({}, {}, 1800);

// the six vendor apps drift in, then each folds into its own tile on the dashboard
const centre = (el) => {
  let x = el.offsetWidth / 2; let y = el.offsetHeight / 2;
  for (let node = el; !node.classList.contains('stage'); node = node.offsetParent) { x += node.offsetLeft; y += node.offsetTop; }
  return { x, y };
};
$$('.app').forEach((app, i) => {
  const tile = $(`[data-tile="${app.dataset.app}"]`);
  const to = (axis) => () => centre(tile)[axis] - centre(app)[axis];
  const deep = 60 + ((i * 37) % 5) * 45;
  tl.fromTo(app, { y: () => innerHeight * 0.5 + deep, autoAlpha: 0 }, { y: deep * 0.4, autoAlpha: 1, duration: 60, ease: 'power2.out' }, 120 + i * 6)
    .to(app, { y: -deep * 0.35, duration: 215 - i * 6 }, 180 + i * 6)
    .to(app, { x: to('x'), y: to('y'), scale: 0.5, rotation: i % 2 ? 8 : -8, duration: 60, ease: 'power2.in' }, 400 + i * 5)
    .to(app, { autoAlpha: 0, duration: 12 }, 450 + i * 5);
});
tl.fromTo('.dash', { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 35, ease: 'power2.out' }, 425)
  .fromTo('.dash li > *', { opacity: 0 }, { opacity: 1, duration: 10, stagger: 1.6 }, 462)
  .fromTo('.dash-ask', { opacity: 0 }, { opacity: 1, duration: 15 }, 520)
  .to('#before', { autoAlpha: 0, y: -30 }, 400)
  .fromTo('#after', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0 }, 445);
const leakTag = $('#tag-leak');
$$('#log-leak li').forEach((line, i) => tl.fromTo(line, { opacity: 0.28 }, { opacity: 1, duration: 10 }, [625, 665, 755, 790][i]));
tl.fromTo('#tag-leak', { opacity: 0 }, { opacity: 1, duration: 12 }, 640)
  .fromTo('#tag-energy', { opacity: 0 }, { opacity: 1, duration: 12 }, 950)
  .fromTo('#tag-home', { opacity: 0 }, { opacity: 1, duration: 12 }, 1685);
function labelLeak() {
  const fixed = tl.time() > 775;
  leakTag.classList.toggle('is-alert', !fixed);
  leakTag.classList.toggle('is-safe', fixed);
  leakTag.lastElementChild.textContent = fixed ? 'Valve closed' : 'Kitchen leak';
}
tl.eventCallback('onUpdate', labelLeak);
labelLeak();

if (!still) {
  // the words fade as their scene scrolls away, so they never cross the next one
  let end = 0;
  scenes.forEach((scene) => {
    end += Number(scene.style.getPropertyValue('--length'));
    if (scene !== scenes.at(-1)) tl.fromTo([...scene.firstElementChild.children], { opacity: 1 }, { opacity: 0, duration: 45, immediateRender: false }, end - 85);
  });
}

if (still) {
  // no scroll-driven motion: each section shows its finished view
  const jump = (time) => { tl.time(time); labelLeak(); draw(); };
  scenes.forEach((scene) => ScrollTrigger.create({
    trigger: scene, start: 'top 55%', end: 'bottom 55%', onToggle: ({ isActive }) => isActive && jump(Number(scene.dataset.still)),
  }));
  ScrollTrigger.create({ trigger: '#waitlist', start: 'top bottom', onToggle: ({ isActive }) => { story.end = isActive ? 1 : 0; draw(); } });
  jump(0);
} else {
  ScrollTrigger.create({ trigger: '.story', start: 'top top', end: 'bottom bottom', scrub: 0.9, animation: tl, invalidateOnRefresh: true });
  gsap.to(story, { end: 1, ease: 'none', scrollTrigger: { trigger: '#waitlist', start: 'top bottom', end: 'top 20%', scrub: 0.9 } });
  // words rise into place once, as their scene arrives
  $$('.opening > *').forEach((el, i) => gsap.from(el, { opacity: 0, y: 34, duration: 1.1, delay: 0.25 + i * 0.18, ease: 'power3.out' }));
  $$('.band > *, .wires li').forEach((el) => gsap.from(el, { y: 36, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 92%' } }));
}

/* draw only while the community is on screen */
const onScreen = new Set();
const watch = new IntersectionObserver((entries) => {
  entries.forEach((e) => onScreen[e.isIntersecting ? 'add' : 'delete'](e.target));
  document.body.classList.toggle('world-off', !onScreen.size);
  if (still) draw();
});
[$('.story'), $('#waitlist')].forEach((el) => watch.observe(el));
if (!still) gsap.ticker.add(() => onScreen.size && draw());

/* ---------- clicks that change the community ---------- */
const change = (target, values) => (still
  ? (gsap.set(target, values), draw())
  : gsap.to(target, { duration: 1.6, ease: 'power3.inOut', overwrite: true, ...values }));

$$('[data-gate]').forEach((b) => b.addEventListener('click', () => {
  const open = b.dataset.gate === '1';
  // only the gate moves: overwriting the rest would stop the scroll story
  if (still) { story.gate = Number(open); draw(); } else gsap.to(story, { gate: Number(open), duration: 1.8, ease: 'power2.inOut', overwrite: false });
  $('#gate-state').textContent = open ? 'You approved. Gate 2 is open.' : 'You denied it. Gate 2 stays closed.';
}));

const QUIET = { on: 0, leak: 0, fixed: 0, old: 0, energy: 0, doors: 0, locked: 0 };
const HIGH = { on: 1, px: -30, py: 46, pz: 84, tx: 2, ty: 0, tz: 4 };
const CLUB = { on: 1, px: -13, py: 11, pz: 27, tx: 0, ty: 1, tz: -5 };
const answers = {
  okay: ['Mostly. All 412 locks are secure and energy is 8% below last week. Villa 37 had a kitchen leak, so I closed its valve.', '14:02 agent closed valve, Villa 37', { ...HIGH, leak: 1, fixed: 1 }],
  leaks: ['Two. Villa 37 had a kitchen leak, and I closed its valve at 14:02. The laundry leak in Villa 112 was fixed on Monday.', '14:02 agent closed valve, Villa 37', { ...HIGH, leak: 1, fixed: 1, old: 1 }],
  energy: ['Villas 54, 8 and 91. Villa 54 used twice its usual amount, mostly on cooling.', '09:15 agent read 120 energy meters', { ...HIGH, px: -60, py: 40, pz: 62, energy: 1 }],
  doors: ['That locks 4 doors at the clubhouse at 23:00. Should I go ahead?', '16:40 agent asked to lock 4 doors', { ...CLUB, doors: 1 }],
  yes: ['Done. All 4 clubhouse doors will lock at 23:00.', '16:41 you approved: lock 4 doors at 23:00', { ...CLUB, doors: 1, locked: 1 }],
  no: ['Okay. I have not changed anything.', '16:41 you denied: lock 4 doors', { ...CLUB }],
};
const prompts = $$('[data-ask]');
const takeCamera = () => { if (!demo.on) Object.assign(demo, { px: story.px, py: story.py, pz: story.pz, tx: story.tx, ty: story.ty, tz: story.tz, on: 1 }); }; // start from where the camera is
function answer(key) {
  const [reply, log, view] = answers[key];
  $('#reply').textContent = reply;
  $('#log').textContent = log;
  $('#approve').hidden = key !== 'doors';
  takeCamera();
  change(demo, { ...QUIET, ...view });
}
prompts.forEach((b) => b.addEventListener('click', () => {
  prompts.forEach((other) => other.setAttribute('aria-pressed', other === b));
  answer(b.dataset.ask);
}));
$$('[data-say]').forEach((b) => b.addEventListener('click', () => {
  answer(b.dataset.say);
  $('[data-ask="doors"]').focus(); // the button that had focus is gone
}));
ScrollTrigger.create({ trigger: '#demo', start: 'top 60%', end: 'bottom 40%', onToggle: ({ isActive }) => !isActive && demo.on && change(demo, QUIET) });

/* ---------- each owner's own controls ---------- */
const cooling = [23, 22, 24];
const picks = $$('[data-home]');
let mine = 0;
function showHome() {
  const home = homes[mine];
  const lit = home.lit ??= { down: home.down, up: home.up, locked: home.locked };
  const away = !lit.down && !lit.up && lit.locked && cooling[mine] === 27;
  picks.forEach((b, i) => b.setAttribute('aria-pressed', i === mine));
  $$('[data-switch]').forEach((b) => b.setAttribute('aria-checked', Boolean(lit[b.dataset.switch])));
  $('#door-state').textContent = lit.locked ? 'Locked' : 'Unlocked';
  $('#cooling').textContent = `${cooling[mine]}°`;
  $('#leave').textContent = away ? 'I’m home' : 'Leaving home';
  $('#tag-home b').textContent = picks[mine].textContent;
  $('#tag-home span').textContent = away ? 'Away, all off and locked' : `${lit.down || lit.up ? 'Lights on' : 'Lights off'}, ${lit.locked ? 'locked' : 'unlocked'}`;
  $('#tag-home').classList.toggle('is-safe', Boolean(lit.locked));
  tags[2].at = home.at;
  change(home, { ...lit, duration: 0.5 });
  return away;
}
picks.forEach((b, i) => b.addEventListener('click', () => {
  mine = i; showHome(); takeCamera(); change(demo, { ...QUIET, on: 1, ...frontOf(homes[i].at) });
}));
$$('[data-switch]').forEach((b) => b.addEventListener('click', () => { homes[mine].lit[b.dataset.switch] ^= 1; showHome(); }));
$$('[data-cool]').forEach((b) => b.addEventListener('click', () => { cooling[mine] = gsap.utils.clamp(18, 28, cooling[mine] + Number(b.dataset.cool)); showHome(); }));
$('#leave').addEventListener('click', () => {
  const back = showHome(); // true when nobody is home yet
  Object.assign(homes[mine].lit, { down: +back, up: 0, locked: 1 }); cooling[mine] = back ? 23 : 27; showHome();
});
showHome();
// scrolling away hands the camera back to the story, at the first home
ScrollTrigger.create({ trigger: '#home', start: 'top 60%', end: 'bottom 40%', onToggle: ({ isActive }) => { if (!isActive && demo.on) { change(demo, QUIET); mine = 0; showHome(); } } });
