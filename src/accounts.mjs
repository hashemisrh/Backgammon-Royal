export function sessionToken(request) {
  return request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f-]{36})$/)?.[1];
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function medal(wins, games) {
  const rate = games ? wins / games : 0;
  if (rate > .9) return 'gold-star';
  if (rate > .7) return 'gold';
  if (rate > .4) return 'silver';
  if (rate > .1) return 'bronze';
  return 'wood';
}

export async function readProfile(db, token) {
  if (!token) return null;
  const row = await db.prepare(`SELECT p.id, p.display_name AS name, p.email, p.avatar,
    p.email_verified_at IS NOT NULL AS verified,
    (SELECT COUNT(*) FROM match_results WHERE winner_id = p.id) AS wins,
    (SELECT COUNT(*) FROM match_results WHERE loser_id = p.id) AS losses
    FROM players p WHERE p.session_hash = ?`).bind(await hashToken(token)).first();
  if (!row) return null;
  const { losses, ...player } = row;
  const games = player.wins + losses;
  return { ...player, games, medal: medal(player.wins, games) };
}

export async function accountRequest(request, db) {
  const token = sessionToken(request);
  if (request.method === 'GET') {
    const profile = await readProfile(db, token);
    return profile ? json({ profile }) : json({ error: 'registration required' }, 401);
  }
  if (!['POST', 'PATCH'].includes(request.method)) return json({error:'method'}, 405);
  const input = await request.json().catch(() => null);
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  const avatar = input?.avatar || null;
  if (!name || name.length > 40 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (avatar !== null && (typeof avatar !== 'string' || avatar.length > 140000 ||
       !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)))) return json({error:'invalid profile'}, 400);
  const current = request.method === 'PATCH' ? await readProfile(db, token) : null;
  if (request.method === 'PATCH' && !current) return json({error:'registration required'}, 401);
  const existing = await db.prepare('SELECT id FROM players WHERE email = ?').bind(email).first();
  if (existing && existing.id !== current?.id) return json({error:'email already registered'}, 409);
  if (current) {
    await db.prepare(`UPDATE players SET display_name = ?, avatar = ?,
      email_verified_at = CASE WHEN email = ? THEN email_verified_at ELSE NULL END, email = ? WHERE id = ?`)
      .bind(name, avatar, email, email, current.id).run();
    return json({ profile: await readProfile(db, token) });
  }
  if (!avatar) return json({error:'profile photo required'}, 400);
  const session = crypto.randomUUID();
  await db.prepare('INSERT INTO players (id, email, display_name, avatar, session_hash) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), email, name, avatar, await hashToken(session)).run();
  return json({ token: session, profile: await readProfile(db, session) }, 201);
}

function json(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control':'no-store'}});
}
