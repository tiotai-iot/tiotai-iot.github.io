const $ = (selector) => document.querySelector(selector);

import('./story.js'); // the 3D is heavy, so the page and its form work without waiting for it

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
  dispatchEvent(new Event('resize')); // the story measures itself again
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

/* ---------- waitlist: email first, details second ---------- */
const WAITLIST_URL = import.meta.env.VITE_WAITLIST_URL;
const join = $('#join');
const details = $('#details');
const email = $('#email');
const ref = new URLSearchParams(location.search).get('ref') ?? '';
// proves to the server that the details come from the browser that signed up
const token = crypto.randomUUID();
const TIERS = {
  design: 'You qualify as a design partner. Johan will reach out within 48 hours.',
  priority: 'You have priority access, right after the design partners.',
  early: 'You have early access. Add your details below to move up.',
};

function say(text, isError = false) {
  $('#form-status').textContent = text;
  $('#form-status').classList.toggle('is-error', isError);
}

async function send(form, extra) {
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  say('Saving…');
  try {
    if (!WAITLIST_URL) throw new Error('VITE_WAITLIST_URL is not set');
    const res = await fetch(`${WAITLIST_URL}/priority`, {
      method: 'POST',
      body: new URLSearchParams([...new FormData(form), ...Object.entries({ token, ...extra })]),
      signal: AbortSignal.timeout(20000),
    });
    if (res.status === 400) {
      email.setAttribute('aria-invalid', true);
      say('That email address was not accepted. Check it and try again.', true);
      return null;
    }
    if (!res.ok) throw new Error(`waitlist answered ${res.status}`);
    say('');
    return await res.json();
  } catch (err) {
    console.error(err);
    say('We could not save that. Try again later, or email johan@tiotai.com.', true);
    return null;
  } finally {
    button.disabled = false;
  }
}

function showPlace({ position, tier, code }) {
  $('#place-number').textContent = `You are number ${position} on the waitlist.`;
  $('#place-tier').textContent = TIERS[tier];
  $('#share-link').value = `${location.origin}/?ref=${code}`;
  $('#place').hidden = false;
  $('#place').focus();
}

join.addEventListener('submit', async (event) => {
  event.preventDefault();
  const invalid = !email.checkValidity();
  email.setAttribute('aria-invalid', invalid);
  if (invalid) {
    say('Enter an email address like name@example.com.', true);
    return email.focus();
  }
  const answer = await send(join, { ref });
  if (!answer) return;
  // a known address gets no position, so nobody can look up someone else's
  if (!answer.position) return say('This email is on the waitlist. To change your details, email johan@tiotai.com.');
  join.hidden = true;
  details.hidden = false;
  showPlace(answer);
});

details.addEventListener('submit', async (event) => {
  event.preventDefault();
  const answer = await send(details, { step: 'details', email: email.value });
  if (!answer) return;
  details.hidden = true;
  showPlace(answer);
  if (answer.tier === 'early') $('#place-tier').textContent = 'You have early access.';
});

$('#share-copy').addEventListener('click', async ({ target }) => {
  await navigator.clipboard.writeText($('#share-link').value);
  target.textContent = 'Copied';
  setTimeout(() => { target.textContent = 'Copy'; }, 2000);
});
