// The waitlist rules. build-workflow.js copies both functions into the n8n workflow, so each must stand alone.

/* Clean one request. Returns { ok, ... } or { ok: false, status, reply }. */
export function check(body) {
  const text = (value, max) => String(value ?? '').trim().slice(0, max);
  // "website" is hidden from people; only bots fill it
  if (text(body.website, 10)) return { ok: false, status: 200, reply: { ok: true } };

  const email = text(body.email, 300).toLowerCase();
  const token = text(body.token, 36).toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, reply: { error: 'invalid_email' } };
  }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token)) {
    return { ok: false, status: 400, reply: { error: 'invalid_token' } };
  }
  const roles = ['manager', 'owner', 'facilities', 'homeowner', 'other'];
  return {
    ok: true,
    email,
    token,
    ref: text(body.ref, 8).toLowerCase(),
    details: body.step === 'details' && {
      name: text(body.name, 120),
      company: text(body.company, 120),
      role: roles.includes(body.role) ? body.role : '',
      units: Math.min(Math.max(Math.floor(Number(body.units)) || 0, 0), 1000000),
      systems: text(body.systems, 500),
      pilot: body.pilot === 'yes',
      city: text(body.city, 80),
    },
  };
}

/* Work out what to save and what to answer, given a checked request and every row so far. */
export function decide(request, rows) {
  const tierOrder = ['design', 'priority', 'early'];
  const rank = (row, all) => {
    const referrals = all.filter((other) => other.referredBy === row.code).length;
    const manager = row.role === 'manager';
    let tier = 'early';
    if (row.detailed || manager || row.referredBy) tier = 'priority';
    if (manager && row.pilot && row.units >= 50) tier = 'design';
    const score = (row.pilot ? 100 : 0) + Math.min(row.units, 500) / 10 + (row.detailed ? 20 : 0)
      + Math.min(referrals, 10) * 10;
    return { ...row, tier, score };
  };
  const answer = (status, reply, save = []) => ({ status, reply, save });

  const known = rows.find((row) => row.email === request.email);
  let mine;
  if (request.details) {
    // only the browser that signed up holds the token, so nobody can edit someone else's entry
    if (!known || known.token !== request.token) return answer(403, { error: 'not_yours' });
    mine = { ...known, ...request.details, detailed: true };
  } else {
    if (known && known.token !== request.token) return answer(200, { ok: true, known: true });
    const referrer = rows.find((row) => row.code === request.ref && row.email !== request.email);
    mine = known ?? {
      email: request.email, token: request.token, code: request.token.slice(0, 8),
      referredBy: referrer ? referrer.code : '',
      name: '', company: '', role: '', units: 0, systems: '', pilot: false, city: '', detailed: false,
    };
  }

  const all = [...rows.filter((row) => row.email !== mine.email), mine];
  const ranked = all.map((row) => rank(row, all)).sort((a, b) =>
    tierOrder.indexOf(a.tier) - tierOrder.indexOf(b.tier) || b.score - a.score || (a.id ?? Infinity) - (b.id ?? Infinity) || 0);
  const place = ranked.findIndex((row) => row.email === mine.email);
  return answer(
    200,
    { ok: true, position: place + 1, tier: ranked[place].tier, code: mine.code },
    // the referrer is saved again too, because their score just changed
    ranked.filter((row) => row.email === mine.email || (mine.referredBy && row.code === mine.referredBy)),
  );
}
