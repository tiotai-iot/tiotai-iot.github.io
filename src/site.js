import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const LIGHT = '#e9f0f3';
const BLUE = '#4499f3';
const AMBER = '#ffb000';
const EMPTY = '#2b3f4b';
const still = matchMedia('(prefers-reduced-motion: reduce)');

/* Size a canvas to its box at screen resolution and return a context in CSS pixels. */
function fit(canvas) {
  const { clientWidth: w, clientHeight: h } = canvas;
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { ctx, w, h };
}

/* ---------- photographs redrawn as squares, like the dots in the logo ---------- */
function squares(box) {
  const img = box.querySelector('img');
  const canvas = box.appendChild(document.createElement('canvas'));
  const cell = Number(box.dataset.cell);
  const wave = 'wave' in box.dataset && !still.matches;
  const state = { grown: wave ? 0 : 1 };
  let view;
  let cells = [];

  // Read the photo once per size: lighter areas become bigger squares, water becomes blue ones
  function sample() {
    view = fit(canvas);
    const cols = Math.ceil(view.w / cell);
    const rows = Math.ceil(view.h / cell);
    if (!cols || !rows) return;
    const small = document.createElement('canvas');
    small.width = cols;
    small.height = rows;
    const ctx = small.getContext('2d');
    const scale = Math.max(cols / img.naturalWidth, rows / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (cols - w) / 2, (rows - h) / 2, w, h);
    const { data } = ctx.getImageData(0, 0, cols, rows);
    cells = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const [r, g, b] = data.subarray((y * cols + x) * 4);
        const light = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
        const fade = Math.min(1, y / (rows * 0.35));
        const allBlue = 'blue' in box.dataset;
        const water = allBlue || (b > r + 25 && g > r + 10);
        // the AQUA photo is dark all over, so it is lifted to bring out its waves
        const weight = allBlue ? light * 2.4 : light * 1.25 + (water ? 0.2 : -0.08);
        const size = Math.min(1, weight) * fade * (cell - 1);
        if (size < 0.7) continue;
        cells.push({ x: (x + 0.5) * cell, y: (y + 0.5) * cell, size, water, at: x / cols });
      }
    }
    draw();
  }

  function draw() {
    const { ctx, w, h } = view;
    ctx.clearRect(0, 0, w, h);
    for (const c of cells) {
      // grows in as one wave from left to right
      const size = c.size * Math.max(0, Math.min(1, state.grown * 2 - c.at));
      ctx.fillStyle = c.water ? BLUE : LIGHT;
      ctx.fillRect(c.x - size / 2, c.y - size / 2, size, size);
    }
  }

  function start() {
    new ResizeObserver(sample).observe(canvas);
    box.classList.add('is-drawn');
    if (wave) {
      gsap.to(state, { grown: 1, duration: 1.6, ease: 'power2.out', onUpdate: () => view && draw() });
    }
  }
  if (img.complete && img.naturalWidth) start();
  else img.addEventListener('load', start, { once: true });
}
document.querySelectorAll('.squares').forEach(squares);

/* ---------- tank 2: scrolling drains it, the agent reacts, the team refills it ---------- */
const tank = document.querySelector('.tank');
const tankCanvas = tank.querySelector('canvas');
const steps = [...tank.querySelectorAll('.steps li')];
const water = { level: 18, time: 0, paused: true };
let tankView;

function drawTank() {
  if (!tankView) return;
  const { ctx, w, h } = tankView;
  const cell = 12;
  const cols = Math.floor(w / cell);
  const rows = Math.floor(h / cell);
  const line = Math.round(rows * 0.8);
  ctx.clearRect(0, 0, w, h);
  for (let x = 0; x < cols; x++) {
    const wave = Math.sin(x * 0.22 + water.time) + Math.sin(x * 0.09 - water.time * 0.7);
    const surface = rows * (1 - water.level / 100) + wave * 0.9;
    for (let y = 0; y < rows; y++) {
      const depth = y - surface;
      const size = depth < 0 ? 2 : Math.min(cell - 2, 4 + depth * 1.4);
      ctx.fillStyle = depth >= 0 ? BLUE : EMPTY;
      if (y === line && water.level < 20) ctx.fillStyle = AMBER;
      const s = y === line && water.level < 20 ? cell - 2 : size;
      ctx.fillRect(x * cell + (cell - s) / 2, h - (rows - y) * cell + (cell - s) / 2, s, s);
    }
  }
}
new ResizeObserver(() => {
  tankView = fit(tankCanvas);
  drawTank();
}).observe(tankCanvas);

/* The HTML, CSS and one drawn frame are the still version; this makes it live. */
gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
  const level = tank.querySelector('#level');
  const pump = tank.querySelector('#pump-state');
  const label = tank.querySelector('.level');
  const stepAt = [0, 0.4, 0.56, 0.72];

  const show = (progress) => {
    const now = stepAt.findLastIndex((at) => progress >= at);
    steps.forEach((step, i) => step.classList.toggle('is-now', i === now));
    water.paused = now >= 2;
    // rides on the surface, or on the 20% line once the water is below it
    label.style.transform = `translateY(${(-(Math.max(water.level, 20) - 20) / 100) * (tankView?.h ?? 0)}px)`;
    level.textContent = Math.round(water.level);
    pump.textContent = water.paused ? 'paused' : 'running';
    drawTank();
  };

  tank.classList.add('is-live');
  water.level = 64;
  gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: tank, start: 'top top', end: 'bottom bottom', scrub: 0.4 },
    onUpdate() { show(this.progress()); },
  })
    .to(water, { level: 18, duration: 0.42 }, 0)
    .to(water, { level: 46, duration: 0.2 }, 0.78)
    .set({}, {}, 1);
  show(0);

  // The water moves only while the pump runs
  const ripple = (_, delta) => {
    if (water.paused) return;
    water.time += delta * 0.0018;
    drawTank();
  };
  ScrollTrigger.create({
    trigger: tank, start: 'top bottom', end: 'bottom top',
    onToggle: ({ isActive }) => (isActive ? gsap.ticker.add(ripple) : gsap.ticker.remove(ripple)),
  });

  return () => {
    gsap.ticker.remove(ripple);
    tank.classList.remove('is-live');
    label.style.transform = '';
    Object.assign(water, { level: 18, paused: true });
    level.textContent = '18';
    pump.textContent = 'paused';
    drawTank();
  };
});

/* ---------- agent mode: shows llms.txt, the same file agents fetch ---------- */
const agent = document.querySelector('#agent');
const agentText = agent.querySelector('pre');
const modes = [...document.querySelectorAll('[data-mode]')];

async function setMode(mode) {
  const on = mode === 'agent';
  if (on && !agentText.textContent) {
    const res = await fetch(`${import.meta.env.BASE_URL}llms.txt`);
    if (!res.ok) return location.assign('./llms.txt');
    agentText.textContent = await res.text();
  }
  document.body.classList.toggle('is-agent', on);
  agent.hidden = !on;
  modes.forEach((link) => (link.dataset.mode === mode ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current')));
  scrollTo({ top: 0, behavior: 'instant' });
  ScrollTrigger.refresh();
}
const modeInUrl = () => new URLSearchParams(location.search).get('mode') || 'human';

modes.forEach((link) => link.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  if (link.dataset.mode === modeInUrl()) return;
  history.pushState(null, '', link.dataset.mode === 'agent' ? '?mode=agent' : location.pathname);
  setMode(link.dataset.mode);
}));
addEventListener('popstate', () => {
  if (modeInUrl() !== (agent.hidden ? 'human' : 'agent')) setMode(modeInUrl());
});
if (modeInUrl() === 'agent') setMode('agent');

agent.querySelector('#copy').addEventListener('click', async ({ target }) => {
  await navigator.clipboard.writeText(agentText.textContent);
  target.textContent = 'Copied';
  setTimeout(() => { target.textContent = 'Copy text'; }, 2000);
});

/* ---------- waitlist ---------- */
const WAITLIST_URL = import.meta.env.VITE_WAITLIST_URL;
const form = document.querySelector('#waitlist-form');
const email = form.querySelector('#email');
const button = form.querySelector('button');
const status = document.querySelector('#form-status');

function say(text, isError) {
  status.textContent = text;
  status.classList.toggle('is-error', isError);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const invalid = !email.checkValidity();
  email.setAttribute('aria-invalid', invalid);
  if (invalid) {
    say('Enter an email address like name@example.com.', true);
    return email.focus();
  }

  button.disabled = true;
  say('Adding you to the waitlist…', false);
  try {
    if (!WAITLIST_URL) throw new Error('VITE_WAITLIST_URL is not set');
    const res = await fetch(`${WAITLIST_URL}/join`, {
      method: 'POST',
      body: new URLSearchParams(new FormData(form)),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 400) {
      email.setAttribute('aria-invalid', true);
      say('That email address was not accepted. Check it and try again.', true);
    } else if (res.status === 429) {
      say('Too many tries from this connection. Wait an hour, or email johan@tiotai.com.', true);
    } else if (!res.ok) {
      throw new Error(`waitlist answered ${res.status}`);
    } else {
      form.reset();
      say('You are on the waitlist. We will email you when there is something to try.', false);
    }
  } catch (err) {
    console.error(err);
    say('We could not reach the waitlist, so you are not on it yet. Try again later, or email johan@tiotai.com.', true);
  } finally {
    button.disabled = false;
  }
});
