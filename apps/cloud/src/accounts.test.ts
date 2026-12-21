// App accounts (SPEC section 8.4, decision 59): usernames and passwords, linking providers, limits, the reset code and
// the move from the first schema.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp, FRESH_MS } from './app.ts';
import { SCHEMA_1, SCHEMA_VERSION, Store } from './db.ts';
import { hashCode, hashPassword, newResetCode, outdated, passwordProblem, verifyPassword } from './passwords.ts';
import type { Provider } from './providers.ts';

const URL_ = new URL('http://localhost:8788/');
const ORIGIN = URL_.origin;
const CHEAP = { log2N: 10, r: 8, p: 1 };
const GOOD = 'correct horse battery';

/** A provider that signs in whoever the test names in the code ("code-<subject>"). */
const fake: Provider = {
  id: 'fake', name: 'Fake',
  start: () => ({ url: new URL('https://provider.example/authorize?x=1'), state: 'S'.repeat(43), verifier: 'V'.repeat(43) }),
  finish: async (code) => {
    if (!code.startsWith('code-')) throw new Error('bad code');
    return { subject: code.slice(5), name: `Person ${code.slice(5)}` };
  },
};

function setup(over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const store = new Store(':memory:');
  let t = 1_800_000_000_000;
  const lines: Record<string, unknown>[] = [];
  const app = createApp({
    store, publicUrl: URL_, providers: [fake], devLogin: true, passwords: true, cost: CHEAP, now: () => t, log: (l) => lines.push(l),
    clientIp: (c) => c.req.header('x-test-ip') ?? '10.0.0.1', ...over,
  });
  const req = (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.cookie) headers.set('cookie', init.cookie);
    if (init.method && init.method !== 'GET' && !headers.has('origin')) headers.set('origin', ORIGIN);
    if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
    return app.request(path, { ...init, headers });
  };
  const cookieOf = (r: Response) => {
    const v = /archboard_session=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1];
    return v ? `archboard_session=${v}` : undefined;
  };
  const post = (path: string, body: unknown, init: RequestInit & { cookie?: string } = {}) => req(path, { method: 'POST', body: JSON.stringify(body), ...init });
  const signUp = async (username: string, password = GOOD, extra: Record<string, string> = {}) => {
    const r = await post('/auth/password/sign-up', { username, password, ...extra });
    expect(r.status).toBe(201);
    return cookieOf(r)!;
  };
  const me = async (cookie?: string) => ((await (await req('/api/me', { cookie })).json()) as {
    user: { id: string; name: string; username: string | null; linked: string[]; fresh: boolean } | null;
    accounts: { passwords: boolean; signUp: string };
  });
  /** Go through the fake provider: to sign in, or (with a session cookie and `link`) to link it. */
  const viaProvider = async (code: string, cookie = '', link = false) => {
    let oauthCookie: string;
    if (link) {
      const r = await req('/api/me/links/fake', { method: 'POST', cookie });
      expect(r.status).toBe(200);
      expect(((await r.json()) as { url: string }).url).toBe('https://provider.example/authorize?x=1');
      oauthCookie = /archboard_oauth=([^;]+)/.exec(r.headers.get('set-cookie')!)![1]!;
    } else {
      oauthCookie = /archboard_oauth=([^;]+)/.exec((await req('/auth/fake')).headers.get('set-cookie')!)![1]!;
    }
    const back = await req(`/auth/fake/callback?code=${code}&state=${'S'.repeat(43)}`, { cookie: [cookie, `archboard_oauth=${oauthCookie}`].filter(Boolean).join('; ') });
    return { location: back.headers.get('location'), cookie: cookieOf(back) };
  };
  return { store, app, req, post, signUp, me, viaProvider, cookieOf, lines, advance: (ms: number) => { t += ms; } };
}

describe('password hashes', () => {
  it('scrypt with its settings in the stored value; only the right password matches', async () => {
    const h = await hashPassword(GOOD, CHEAP);
    expect(h).toMatch(/^scrypt\$10\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(await verifyPassword(GOOD, h)).toBe(true);
    expect(await verifyPassword('correct horse battery!', h)).toBe(false);
    expect(await hashPassword(GOOD, CHEAP)).not.toBe(h); // a new salt each time
    for (const broken of ['', 'scrypt$10$8$1$$', 'bcrypt$10$8$1$a$b', 'scrypt$40$8$1$aaaa$bbbb']) expect(await verifyPassword(GOOD, broken)).toBe(false);
    expect(outdated(h)).toBe(true);
    expect(outdated(await hashPassword(GOOD))).toBe(false);
  }, 20_000);

  it('password rules: length, not the username, not a common one; no character classes', () => {
    expect(passwordProblem('short', null)).toMatch(/at least 10/);
    expect(passwordProblem('x'.repeat(201), null)).toMatch(/at most 200/);
    expect(passwordProblem('dara.sok.01', 'dara.sok.01')).toMatch(/username/);
    expect(passwordProblem('Password123', null)).toMatch(/too easy/);
    expect(passwordProblem('aaaaaaaaaaaa', null)).toMatch(/too easy/);
    expect(passwordProblem('all lower case words', null)).toBeNull();
  });

  it('reset codes are 12 unambiguous characters; their hash ignores case and dashes', () => {
    const code = newResetCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(hashCode(code.toLowerCase().replace(/-/g, ' '))).toBe(hashCode(code));
  });
});

describe('the database moves from schema 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'archboard-schema-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps every person, session and diagram; providers become identities; deleting still cascades', () => {
    const file = join(dir, 'v1.db');
    const old = new DatabaseSync(file);
    old.exec('PRAGMA foreign_keys = ON;');
    old.exec(SCHEMA_1);
    old.exec('PRAGMA user_version = 1');
    old.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run('u1', 'github', '99', 'Dara', 5);
    old.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run('u2', 'google', 'g-1', 'Sok', 6);
    old.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('h1', 'u1', 9_999_999_999_999);
    old.prepare('INSERT INTO diagrams VALUES (?, ?, ?, ?, ?, ?, ?)').run('d1', 'u1', 'Shop', '{}', 3, 1, 2);
    old.close();

    const s = new Store(file);
    expect((s.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION);
    expect(s.user('u1')).toEqual({ id: 'u1', name: 'Dara', created: 5 });
    expect(s.userByIdentity('github', '99')?.id).toBe('u1');
    expect(s.userByIdentity('google', 'g-1')?.id).toBe('u2');
    expect(s.identities('u1')).toEqual(['github']);
    expect(s.session('h1')).toMatchObject({ user_id: 'u1', via: '', started: 0 });
    expect(s.get('u1', 'd1')?.version).toBe(3);
    s.deleteUser('u1');
    for (const table of ['identities', 'sessions', 'diagrams']) {
      expect((s.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id = 'u1'`).get() as { n: number }).n).toBe(0);
    }
    expect(s.userByIdentity('google', 'g-1')?.id).toBe('u2');
    s.close();
    const again = new Store(file); // opening a current database changes nothing
    expect(again.identities('u2')).toEqual(['google']);
    again.close();
  });
});

describe('sign up and sign in with a username', () => {
  it('signs up, says who it is, and signs in again later', async () => {
    const { req, post, signUp, me, cookieOf } = setup();
    expect((await me()).accounts).toEqual({ passwords: true, signUp: 'open' });
    const cookie = await signUp('Dara.Sok');
    expect((await me(cookie)).user).toMatchObject({ name: 'dara.sok', username: 'dara.sok', linked: [], fresh: false });
    expect((await req('/api/sign-out', { method: 'POST', cookie })).status).toBe(204);
    const r = await post('/auth/password/sign-in', { username: ' DARA.sok ', password: GOOD });
    expect(r.status).toBe(200);
    expect((await me(cookieOf(r))).user?.username).toBe('dara.sok');
  });

  it('a wrong password and an unknown username get the same answer', async () => {
    const { post, signUp } = setup();
    await signUp('dara');
    const wrong = await post('/auth/password/sign-in', { username: 'dara', password: 'not the password' });
    const unknown = await post('/auth/password/sign-in', { username: 'nobody', password: GOOD });
    const invalid = await post('/auth/password/sign-in', { username: '<script>', password: GOOD });
    for (const r of [wrong, unknown, invalid]) {
      expect(r.status).toBe(401);
      expect(r.headers.get('set-cookie')).toBeNull();
    }
    const bodies = await Promise.all([wrong, unknown, invalid].map((r) => r.json()));
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect(bodies[0]).toEqual({ error: 'wrong-password', message: 'Wrong username or password.' });
  });

  it('refuses a bad username, a weak password, a taken username, not JSON, a big body and another origin', async () => {
    const { req, post, signUp } = setup();
    await signUp('dara');
    expect((await post('/auth/password/sign-up', { username: 'ab', password: GOOD })).status).toBe(400);
    expect((await post('/auth/password/sign-up', { username: 'has space', password: GOOD })).status).toBe(400);
    expect(await (await post('/auth/password/sign-up', { username: 'sok', password: 'short' })).json()).toMatchObject({ error: 'weak-password' });
    expect(await (await post('/auth/password/sign-up', { username: 'DARA', password: GOOD })).json()).toMatchObject({ error: 'username-taken' });
    expect((await req('/auth/password/sign-up', { method: 'POST', body: 'username=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(415);
    expect((await post('/auth/password/sign-up', { username: 'sok', password: 'x'.repeat(5000) })).status).toBe(413);
    expect((await post('/auth/password/sign-in', { username: 'dara', password: GOOD }, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('with a sign-up code: no account without it; a provider no one linked does not make one either', async () => {
    const { post, signUp, me, viaProvider } = setup({ signupCode: 'class-2026' });
    expect((await me()).accounts.signUp).toBe('code');
    for (const code of [undefined, '', 'class-2025']) {
      const r = await post('/auth/password/sign-up', { username: 'dara', password: GOOD, ...(code === undefined ? {} : { code }) });
      expect(r.status).toBe(403);
      expect(await r.json()).toMatchObject({ error: 'bad-code' });
    }
    const cookie = await signUp('dara', GOOD, { code: ' class-2026 ' });
    const first = await viaProvider('code-1');
    expect(first.location).toBe('http://localhost:8788/signin/?signin=no-account');
    expect(first.cookie).toBeUndefined();
    // Linked first, the provider signs in to the same account.
    expect((await viaProvider('code-1', cookie, true)).location).toBe('http://localhost:8788/app/?link=ok');
    const again = await viaProvider('code-1');
    expect(again.location).toBe('http://localhost:8788/app/?signin=ok');
    expect((await me(again.cookie)).user?.username).toBe('dara');
  });

  it('turned off: no password routes, and the editor is told', async () => {
    const { post, req, me } = setup({ passwords: false });
    expect((await me()).accounts).toEqual({ passwords: false, signUp: 'off' });
    expect((await post('/auth/password/sign-up', { username: 'dara', password: GOOD })).status).toBe(404);
    expect((await post('/auth/password/sign-in', { username: 'dara', password: GOOD })).status).toBe(404);
    const dev = await post('/auth/dev', { name: 'Dara' });
    const cookie = /archboard_session=[^;]+/.exec(dev.headers.get('set-cookie')!)![0];
    expect((await req('/api/me/password', { method: 'PUT', cookie, body: JSON.stringify({ username: 'dara', password: GOOD }) })).status).toBe(404);
  });
});

describe('limits on signing in and up', () => {
  it('per username: a few tries, then a wait; other usernames are not held up', async () => {
    const { post, signUp } = setup({ accountRates: { signInUser: { burst: 3, perMinute: 1 } } });
    await signUp('dara');
    await signUp('sokha');
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await post('/auth/password/sign-in', { username: 'dara', password: `wrong guess ${i}` })).status);
    expect(codes).toEqual([401, 401, 401, 429]);
    const held = await post('/auth/password/sign-in', { username: 'DARA', password: GOOD });
    expect(held.status).toBe(429);
    expect(Number(held.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await post('/auth/password/sign-in', { username: 'sokha', password: GOOD })).status).toBe(200);
  });

  it('per address, for signing in and for signing up', async () => {
    const { post, signUp, advance } = setup({ accountRates: { signInIp: { burst: 2, perMinute: 2 }, signUpIp: { burst: 2, perMinute: 2 } } });
    const a = { headers: { 'x-test-ip': '10.0.0.7' } }, b = { headers: { 'x-test-ip': '10.0.0.8' } };
    expect((await post('/auth/password/sign-up', { username: 'one', password: GOOD }, a)).status).toBe(201);
    expect((await post('/auth/password/sign-up', { username: 'two', password: GOOD }, a)).status).toBe(201);
    expect((await post('/auth/password/sign-up', { username: 'three', password: GOOD }, a)).status).toBe(429);
    expect((await post('/auth/password/sign-up', { username: 'three', password: GOOD }, b)).status).toBe(201);
    for (let i = 0; i < 2; i++) expect((await post('/auth/password/sign-in', { username: 'one', password: GOOD }, a)).status).toBe(200);
    expect((await post('/auth/password/sign-in', { username: 'one', password: GOOD }, a)).status).toBe(429);
    advance(60_000);
    expect((await post('/auth/password/sign-in', { username: 'one', password: GOOD }, a)).status).toBe(200);
    void signUp;
  });
});

describe('linking GitHub and Google (here: a fake provider and test accounts)', () => {
  it('links a provider, which then signs in to the same account; unlinks it again', async () => {
    const { req, signUp, me, viaProvider } = setup();
    const cookie = await signUp('dara');
    const id = (await me(cookie)).user!.id;
    expect((await viaProvider('code-5', cookie, true)).location).toBe('http://localhost:8788/app/?link=ok');
    expect((await me(cookie)).user?.linked).toEqual(['fake']);
    const signed = await viaProvider('code-5');
    const who = (await me(signed.cookie)).user!;
    expect([who.id, who.name, who.fresh]).toEqual([id, 'dara', true]); // the username stays the name
    expect((await req('/api/me/links/fake', { method: 'DELETE', cookie })).status).toBe(204);
    expect((await me(cookie)).user?.linked).toEqual([]);
    expect((await req('/api/me/links/fake', { method: 'DELETE', cookie })).status).toBe(404);
    // Unlinked, that provider account is a new person again (sign-up is open here).
    expect((await me((await viaProvider('code-5')).cookie)).user?.id).not.toBe(id);
  });

  it('a provider account linked to someone else is refused, and so is a second one of the same provider', async () => {
    const { signUp, me, viaProvider } = setup();
    const other = await viaProvider('code-1'); // code-1 is a provider-only account now
    const cookie = await signUp('dara');
    expect((await viaProvider('code-1', cookie, true)).location).toBe('http://localhost:8788/app/?link=taken');
    expect((await me(cookie)).user?.linked).toEqual([]);
    expect((await me(other.cookie)).user?.linked).toEqual(['fake']);
    expect((await viaProvider('code-2', cookie, true)).location).toBe('http://localhost:8788/app/?link=ok');
    expect((await viaProvider('code-3', cookie, true)).location).toBe('http://localhost:8788/app/?link=other');
    expect((await me(cookie)).user?.linked).toEqual(['fake']);
  });

  it('a link finishes only for the person who started it, still signed in', async () => {
    const { req, signUp, me } = setup();
    const dara = await signUp('dara'), sok = await signUp('sokha');
    const start = await req('/api/me/links/fake', { method: 'POST', cookie: dara });
    const oauth = /archboard_oauth=([^;]+)/.exec(start.headers.get('set-cookie')!)![1];
    for (const cookie of [sok, '']) {
      const r = await req(`/auth/fake/callback?code=code-9&state=${'S'.repeat(43)}`, { cookie: [cookie, `archboard_oauth=${oauth}`].filter(Boolean).join('; ') });
      expect(r.headers.get('location')).toBe('http://localhost:8788/app/?link=failed');
    }
    expect((await me(dara)).user?.linked).toEqual([]);
    expect((await me(sok)).user?.linked).toEqual([]);
    expect((await req('/api/me/links/fake', { method: 'POST' })).status).toBe(401);
    expect((await req('/api/me/links/fake', { method: 'POST', cookie: dara, headers: { origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('never unlinks the last way to sign in', async () => {
    const { req, me, viaProvider } = setup();
    const only = (await viaProvider('code-4')).cookie!;
    const r = await req('/api/me/links/fake', { method: 'DELETE', cookie: only });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: 'last-way' });
    expect((await me(only)).user?.linked).toEqual(['fake']);
  });

  it('test accounts link like a provider (only with ARCHBOARD_DEV_LOGIN)', async () => {
    const { req, post, signUp, me, cookieOf } = setup();
    const cookie = await signUp('dara');
    const id = (await me(cookie)).user!.id;
    expect(await (await post('/api/me/links/dev', { name: 'Dara Test' }, { cookie })).json()).toEqual({ linked: 'dev' });
    const dev = await post('/auth/dev', { name: 'dara test' });
    expect((await me(cookieOf(dev))).user?.id).toBe(id);
    const sok = await signUp('sokha');
    expect(await (await post('/api/me/links/dev', { name: 'Dara Test' }, { cookie: sok })).json()).toMatchObject({ error: 'link-taken' });
    expect((await req('/api/me/links/dev', { method: 'DELETE', cookie })).status).toBe(204);
    const off = setup({ devLogin: false });
    const c2 = await off.signUp('dara');
    expect((await off.post('/api/me/links/dev', { name: 'x' }, { cookie: c2 })).status).toBe(404);
  });
});

describe('changing and resetting a password', () => {
  it('needs the current password; ends the other sessions; the old password stops working', async () => {
    const { req, post, signUp, me, cookieOf } = setup();
    const here = await signUp('dara');
    const elsewhere = cookieOf(await post('/auth/password/sign-in', { username: 'dara', password: GOOD }))!;
    const put = (body: unknown) => req('/api/me/password', { method: 'PUT', cookie: here, body: JSON.stringify(body) });
    expect((await put({ current: 'not it at all', password: 'a brand new one' })).status).toBe(403);
    expect((await put({ password: 'a brand new one' })).status).toBe(403);
    expect((await put({ current: GOOD, password: 'short' })).status).toBe(400);
    expect((await put({ current: GOOD, password: 'a brand new one' })).status).toBe(200);
    expect((await me(here)).user?.username).toBe('dara');
    expect((await me(elsewhere)).user).toBeNull();
    expect((await post('/auth/password/sign-in', { username: 'dara', password: GOOD })).status).toBe(401);
    expect((await post('/auth/password/sign-in', { username: 'dara', password: 'a brand new one' })).status).toBe(200);
  });

  it('a provider-only account can add a username; a fresh provider sign-in replaces a forgotten password', async () => {
    const { req, post, me, viaProvider, advance } = setup();
    const p = (await viaProvider('code-6')).cookie!;
    const put = (cookie: string, body: unknown) => req('/api/me/password', { method: 'PUT', cookie, body: JSON.stringify(body) });
    expect((await put(p, { username: 'x', password: GOOD })).status).toBe(400);
    expect((await put(p, { username: 'Mealea', password: GOOD })).status).toBe(200);
    expect((await me(p)).user).toMatchObject({ username: 'mealea', name: 'mealea', linked: ['fake'] });
    // Forgot it: signing in with the linked provider allows a new one without the current one, for ten minutes.
    const fresh = (await viaProvider('code-6')).cookie!;
    expect((await me(fresh)).user?.fresh).toBe(true);
    expect((await put(fresh, { password: 'remembered now' })).status).toBe(200);
    expect((await post('/auth/password/sign-in', { username: 'mealea', password: 'remembered now' })).status).toBe(200);
    advance(FRESH_MS + 1);
    expect((await me(fresh)).user?.fresh).toBe(false);
    expect((await put(fresh, { password: 'once more again' })).status).toBe(403);
    // A taken username is refused.
    const q = (await viaProvider('code-7')).cookie!;
    expect(await (await put(q, { username: 'mealea', password: GOOD })).json()).toMatchObject({ error: 'username-taken' });
  });

  it('the instructor\'s reset code: works once, runs out, ends every session', async () => {
    const { store, post, signUp, me, cookieOf, advance } = setup();
    const old = await signUp('dara');
    const id = (await me(old)).user!.id;
    const code = newResetCode();
    store.setReset(id, hashCode(code), 1_800_000_000_000 + 3_600_000);
    const reset = (c: string, password = 'my new password') => post('/auth/password/reset', { username: 'dara', code: c, password });
    expect(await (await reset('AAAA-BBBB-CCCC')).json()).toMatchObject({ error: 'bad-reset' });
    expect(await (await reset(code, 'short')).json()).toMatchObject({ error: 'weak-password' });
    const ok = await reset(code.toLowerCase());
    expect(ok.status).toBe(200);
    expect((await me(cookieOf(ok))).user?.id).toBe(id);
    expect((await me(old)).user).toBeNull();
    expect((await reset(code)).status).toBe(401); // once
    expect((await post('/auth/password/sign-in', { username: 'dara', password: 'my new password' })).status).toBe(200);
    const late = newResetCode();
    store.setReset(id, hashCode(late), 1_800_000_000_000 + 1000);
    advance(2000);
    expect((await reset(late)).status).toBe(401);
    expect((await post('/auth/password/reset', { username: 'nobody', code: late, password: 'my new password' })).status).toBe(401);
  });

  it('a username held back by wrong sign-in tries can still use the reset code', async () => {
    const { store, post, signUp, me } = setup();
    const id = (await me(await signUp('dara'))).user!.id;
    for (let i = 0; i < 10; i++) await post('/auth/password/sign-in', { username: 'dara', password: `wrong guess ${i}` });
    expect((await post('/auth/password/sign-in', { username: 'dara', password: GOOD })).status).toBe(429);
    const code = newResetCode();
    store.setReset(id, hashCode(code), 1_800_000_000_000 + 3_600_000);
    expect((await post('/auth/password/reset', { username: 'dara', code, password: 'my new password' })).status).toBe(200);
  });
});

describe('deleting an app account', () => {
  it('removes the password, the links, the reset code, the sessions and the diagrams; logs no secrets', async () => {
    const { store, req, post, signUp, me, viaProvider, lines } = setup();
    const cookie = await signUp('dara.secret', 'my secret passphrase');
    const id = (await me(cookie)).user!.id;
    await viaProvider('code-11', cookie, true);
    await post('/api/me/links/dev', { name: 'Dara Test' }, { cookie });
    store.setReset(id, hashCode(newResetCode()), 2_000_000_000_000);
    expect((await req('/api/me', { method: 'DELETE', cookie })).status).toBe(204);
    for (const table of ['users', 'identities', 'passwords', 'resets', 'sessions', 'diagrams']) {
      expect((store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n).toBe(0);
    }
    expect((await post('/auth/password/sign-in', { username: 'dara.secret', password: 'my secret passphrase' })).status).toBe(401);
    expect(JSON.stringify(lines)).not.toMatch(/dara|secret|passphrase|Dara Test|archboard_session/i);
  });
});
