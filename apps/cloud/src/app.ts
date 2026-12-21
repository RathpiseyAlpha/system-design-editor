// The cloud API (SPEC section 8.4): sign-in, sessions and each person's diagrams. The same service serves the editor's
// files (server.ts), so the editor and the API share one address: the session cookie is first-party and there is no CORS.
//
//   GET    /api/me                  -> {user: {id, name, username, linked, fresh} | null, providers, dev, accounts}
//   POST   /api/sign-out            -> 204, the session ends
//   DELETE /api/me                  -> 204, the person, every way they sign in, their sessions and diagrams are deleted
//   GET    /auth/:provider          -> 302 to the provider;  GET /auth/:provider/callback -> 302 back to the editor
//   POST   /auth/dev {name}         -> only with ARCHBOARD_DEV_LOGIN on a local address: a test account, no provider
//   App accounts (decision 59), only when turned on (ARCHBOARD_PASSWORDS=1):
//   POST   /auth/password/sign-up {username, password, code?}  -> 201 {user} and a session
//   POST   /auth/password/sign-in {username, password}         -> 200 {user} and a session; 401 for a wrong pair
//   POST   /auth/password/reset {username, code, password}     -> 200 {user}: the instructor's one-time code
//   PUT    /api/me/password {password, current?, username?}   -> 200: a new password (other sessions end)
//   POST   /api/me/links/:provider  -> {url}: link that provider to this account (dev: {name} -> {linked})
//   DELETE /api/me/links/:provider  -> 204, or 409 when it is the last way to sign in
//   Diagrams:
//   GET    /api/diagrams            -> {diagrams: [{id, title, version, updated, created, bytes}], max}
//   POST   /api/diagrams {diagram}  -> 201 {id, title, version, updated}
//   GET    /api/diagrams/:id        -> {id, title, version, updated, diagram}
//   PUT    /api/diagrams/:id {diagram, base}  -> {version, updated}, or 409 {current} when it changed since `base`
//   DELETE /api/diagrams/:id        -> 204
//
// Rules: a request that changes anything must come from the editor's own page (its Origin header); another person's
// diagram is "not found", never "forbidden"; every diagram goes through the file format's schema and limits; nothing
// from a request body or a cookie (no username, password or code) is written to the log.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { LIMITS, parseDiagram, serializeDiagram } from '@archboard/engine';
import type { Session, Store, User } from './db.ts';
import { DEFAULT_RATE, Limiter, type RateLimit } from './limit.ts';
import { COST, hashCode, hashPassword, normalUsername, outdated, passwordProblem, USERNAME, verifyPassword, type Cost } from './passwords.ts';
import type { Provider } from './providers.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;
/** A session lasts 30 days from the last visit; it is renewed when less than 15 are left. */
export const SESSION_DAYS = 30;
/** Diagrams a person may keep. */
export const MAX_DIAGRAMS = 500;
/** After signing in with a linked provider, a new password needs no current one for this long (forgotten passwords). */
export const FRESH_MS = 10 * MINUTE;
const MAX_BODY = LIMITS.bytes + 8 * 1024;
const MAX_FORM = 4 * 1024;

/** Sign-in and sign-up limits (SPEC 8.4). Per address they are generous: a classroom can share one NAT address. */
export interface AccountRates { signInUser: RateLimit; signInIp: RateLimit; signUpIp: RateLimit }
export const DEFAULT_ACCOUNT_RATES: AccountRates = {
  signInUser: { burst: 10, perMinute: 1 },
  signInIp: { burst: 60, perMinute: 30 },
  signUpIp: { burst: 30, perMinute: 10 },
};

export interface AppOptions {
  store: Store;
  /** The address people open the editor at (also where providers send the browser back to). */
  publicUrl: URL;
  providers: Provider[];
  /** Offer test accounts without a provider. Only for a local address (server.ts refuses it otherwise). */
  devLogin?: boolean;
  /** App accounts: a username and a password (decision 59). */
  passwords?: boolean;
  /** When set, creating an account (with a password or a first provider sign-in) needs this code. */
  signupCode?: string;
  /** The scrypt settings for new hashes (tests use cheaper ones). */
  cost?: Cost;
  rate?: RateLimit;
  accountRates?: Partial<AccountRates>;
  /** The client's address, for the sign-in limits (server.ts: the socket, or a header the instructor trusts). */
  clientIp?: (c: Context) => string;
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
}

type Env = { Variables: { user: User | null; session: string | null; sess: Session | null } };

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** Equal strings, compared in constant time whatever their lengths. */
const sameSecret = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export function createApp(o: AppOptions) {
  const app = new Hono<Env>();
  const now = o.now ?? Date.now;
  const log = o.log ?? ((line) => console.log(JSON.stringify(line)));
  const limiter = new Limiter(o.rate ?? DEFAULT_RATE, now);
  const rates = { ...DEFAULT_ACCOUNT_RATES, ...o.accountRates };
  const userLimit = new Limiter(rates.signInUser, now), ipLimit = new Limiter(rates.signInIp, now), signUpLimit = new Limiter(rates.signUpIp, now);
  const cost = o.cost ?? COST;
  const clientIp = o.clientIp ?? (() => 'unknown');
  const passwords = !!o.passwords;
  const signUp: 'open' | 'code' | 'off' = !passwords ? 'off' : o.signupCode ? 'code' : 'open';
  const secure = o.publicUrl.protocol === 'https:';
  // On https the cookie gets the __Host- prefix: only this exact host, path / and Secure, so no subdomain can set it.
  const SESSION = 'archboard_session', prefix = secure ? ('host' as const) : undefined;
  const OAUTH = 'archboard_oauth';
  const page = (path: string) => new URL(path, o.publicUrl).toString();
  const home = (q = '') => page(q === '?signin=failed' || q === '?signin=no-account' ? `signin/${q}` : `app/${q}`);
  const byId = new Map(o.providers.map((p) => [p.id, p]));
  const stamp = () => new Date(now()).toISOString();

  app.use('*', async (c, next) => {
    const t = Date.now();
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'same-origin');
    const path = c.req.path.replace(/\/(diagrams|shares|share)\/[^/]+$/, '/$1/:id');
    log({ at: new Date(t).toISOString(), method: c.req.method, path, status: c.res.status, ms: Date.now() - t, user: c.get('user')?.id ?? null });
  });

  // Anything that changes data must come from the editor's own page. SameSite=Lax already keeps the cookie off other
  // sites' form posts; the Origin check closes the rest (and a request with no Origin is refused).
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && (c.req.path.startsWith('/api/') || c.req.path.startsWith('/auth/'))) {
      if (c.req.header('origin') !== o.publicUrl.origin) return c.json({ error: 'bad-origin', message: 'This request did not come from the editor\'s page.' }, 403);
    }
    await next();
  });

  /** The session the cookie names, if it is still good. */
  function lookup(c: Context): { token: string; hash: string; s: Session; user: User } | null {
    const token = getCookie(c, SESSION, prefix);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const hash = hashToken(token), s = o.store.session(hash);
    if (!s) return null;
    if (s.expires <= now()) { o.store.deleteSession(hash); return null; }
    const user = o.store.user(s.user_id);
    return user ? { token, hash, s, user } : null;
  }

  // Who is asking: the session cookie, looked up by its hash, renewed when it is getting old.
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.set('user', null);
    c.set('session', null);
    c.set('sess', null);
    const found = lookup(c);
    if (found) {
      c.set('user', found.user);
      c.set('session', found.hash);
      c.set('sess', found.s);
      const t = now();
      if (found.s.expires - t < (SESSION_DAYS / 2) * DAY) {
        o.store.extendSession(found.hash, t + SESSION_DAYS * DAY);
        setSession(c, found.token);
      }
    }
    await next();
  });

  function setSession(c: Context, token: string) {
    setCookie(c, SESSION, token, { prefix, path: '/', httpOnly: true, secure, sameSite: 'Lax', maxAge: SESSION_DAYS * 86_400 });
  }
  /** A new session for `user`, started by `via` (password, reset or a provider). A session already in this browser ends. */
  function startSession(c: Context, user: User, via: string) {
    const old = getCookie(c, SESSION, prefix);
    if (old && /^[A-Za-z0-9_-]{43}$/.test(old)) o.store.deleteSession(hashToken(old));
    const token = randomBytes(32).toString('base64url'), t = now();
    o.store.addSession(hashToken(token), user.id, t + SESSION_DAYS * DAY, via, t);
    setSession(c, token);
  }
  const publicUser = (u: User) => ({ id: u.id, name: u.name });
  /** A session started by a linked provider in the last minutes: a forgotten password can be replaced without it. */
  const isFresh = (s: Session | null) => !!s && s.via !== '' && s.via !== 'password' && s.via !== 'reset' && now() - s.started < FRESH_MS;

  // Me, sign-out, delete account --------------------------------------------------------------------------------------

  app.get('/api/me', (c) => {
    const u = c.get('user');
    return c.json({
      user: u ? { ...publicUser(u), username: o.store.passwordOf(u.id)?.username ?? null, linked: o.store.identities(u.id), fresh: isFresh(c.get('sess')) } : null,
      providers: o.providers.map((p) => ({ id: p.id, name: p.name })),
      dev: !!o.devLogin,
      accounts: { passwords, signUp },
    });
  });

  app.post('/api/sign-out', (c) => {
    const s = c.get('session');
    if (s) o.store.deleteSession(s);
    deleteCookie(c, SESSION, { prefix, path: '/', secure });
    return c.body(null, 204);
  });

  app.delete('/api/me', (c) => {
    const u = c.get('user');
    if (!u) return signedOut(c);
    o.store.deleteUser(u.id);
    deleteCookie(c, SESSION, { prefix, path: '/', secure });
    log({ at: stamp(), msg: 'account deleted', user: u.id });
    return c.body(null, 204);
  });

  // Sign-in through a provider, or linking one to the signed-in account -----------------------------------------------

  /** Where to send the browser to sign in or link, with the short cookie that must come back with it. */
  function startProvider(c: Context, p: Provider, mode: 'in' | 'link', userId = ''): URL {
    const { url, state, verifier } = p.start();
    // Lax, so the cookie comes back with the provider's top-level redirect; ten minutes to finish.
    setCookie(c, OAUTH, [p.id, state, verifier, mode, userId].join('.'), { path: '/auth', httpOnly: true, secure, sameSite: 'Lax', maxAge: 600 });
    return url;
  }

  app.get('/auth/:provider', (c) => {
    const p = byId.get(c.req.param('provider'));
    if (!p) return c.json({ error: 'not-found' }, 404);
    return c.redirect(startProvider(c, p, 'in').toString(), 302);
  });

  app.get('/auth/:provider/callback', async (c) => {
    const p = byId.get(c.req.param('provider'));
    if (!p) return c.json({ error: 'not-found' }, 404);
    const saved = getCookie(c, OAUTH) ?? '';
    deleteCookie(c, OAUTH, { path: '/auth', secure });
    const [pid = '', state = '', verifier = '', mode = 'in', linkFor = ''] = saved.split('.');
    const code = c.req.query('code'), back = c.req.query('state');
    const linking = mode === 'link';
    const failed = () => c.redirect(home(linking ? '?link=failed' : '?signin=failed'), 302);
    if (!code || !back || pid !== p.id || !state || !same(state, back)) return failed();
    try {
      const who = await p.finish(code, verifier);
      if (linking) {
        // Linking needs the same person still signed in, in this browser, as when it started.
        const here = lookup(c);
        if (!here || !linkFor || here.user.id !== linkFor) return failed();
        const r = o.store.link(here.user.id, p.id, who.subject, now());
        log({ at: stamp(), msg: 'link', provider: p.id, result: r, user: here.user.id });
        return c.redirect(home(`?link=${r}`), 302);
      }
      const user = signInIdentity(p.id, who.subject, who.name);
      if (!user) return c.redirect(home('?signin=no-account'), 302);
      startSession(c, user, p.id);
      return c.redirect(home('?signin=ok'), 302);
    } catch (e) {
      log({ at: stamp(), msg: 'sign-in failed', provider: p.id, error: String((e as Error).message ?? e).slice(0, 200) });
      return failed();
    }
  });

  /**
   * The person a provider account signs in. A provider account linked to no one makes a new account, unless sign-up needs
   * a code (then null: create an account first, then link the provider). The name follows the provider's, unless the
   * person has a username (then the username is their name).
   */
  function signInIdentity(provider: string, subject: string, name: string, create = signUp !== 'code'): User | null {
    const found = o.store.userByIdentity(provider, subject);
    if (found) {
      if (found.name !== name && !o.store.passwordOf(found.id)) { o.store.setName(found.id, name); return { ...found, name }; }
      return found;
    }
    return create ? o.store.createUser(name, now(), { provider, subject }) : null;
  }

  if (o.devLogin) {
    app.post('/auth/dev', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
      if (!name) return c.json({ error: 'bad-request', message: 'Send {"name": "..."}.' }, 400);
      // Test accounts are for the checks on this computer: they always make an account, code or not.
      const user = signInIdentity('dev', name.toLowerCase(), name, true)!;
      startSession(c, user, 'dev');
      return c.json({ user: publicUser(user) });
    });
  }

  // App accounts: a username and a password (decision 59) ----------------------------------------------------------------

  const form = bodyLimit({ maxSize: MAX_FORM, onError: (c) => c.json({ error: 'too-large', message: 'That is too long.' }, 413) });
  /** The JSON body of a small form, or a response saying why not. */
  async function readForm(c: Context): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; res: Response }> {
    if (!/^application\/json\b/i.test(c.req.header('content-type') ?? '')) return { ok: false, res: c.json({ error: 'not-json', message: 'Send the body as application/json.' }, 415) };
    const data = await c.req.json().catch(() => null) as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, res: c.json({ error: 'bad-request', message: 'The body is not a JSON object.' }, 400) };
    return { ok: true, data: data as Record<string, unknown> };
  }
  const text = (v: unknown, max = 256) => (typeof v === 'string' ? v.slice(0, max) : '');
  const tooMany = (c: Context, wait: number) => {
    c.header('Retry-After', String(wait));
    return c.json({ error: 'rate-limited', message: `Too many tries. Wait ${wait} s, then try again.` }, 429);
  };
  /** One try for this address and this username, or the seconds to wait. A reset counts apart from signing in, so
   * someone guessing a person's password cannot also hold back the instructor's reset code. */
  const signInWait = (c: Context, username: string, what: 'in' | 'reset' = 'in') =>
    ipLimit.take(clientIp(c)) || userLimit.take(what === 'reset' ? `reset:${username}` : username);
  // The hash an unknown username is checked against, so a wrong username takes as long as a wrong password.
  let dummy: Promise<string> | null = null;
  const dummyHash = () => (dummy ??= hashPassword(randomBytes(16).toString('base64url'), cost));
  const wrongPair = (c: Context) => c.json({ error: 'wrong-password', message: 'Wrong username or password.' }, 401);
  const badUsername = (c: Context) => c.json({ error: 'bad-username', message: 'A username is 3 to 32 letters, digits, dots, hyphens or underscores, starting with a letter or digit.' }, 400);

  if (passwords) {
    app.use('/auth/password/*', form);

    app.post('/auth/password/sign-up', async (c) => {
      const wait = signUpLimit.take(clientIp(c));
      if (wait) return tooMany(c, wait);
      const f = await readForm(c);
      if (!f.ok) return f.res;
      const username = normalUsername(text(f.data.username, 64)), password = text(f.data.password), code = text(f.data.code);
      // The code first, so someone without it learns nothing, not even which usernames are taken.
      if (o.signupCode && !sameSecret(code.trim(), o.signupCode)) return c.json({ error: 'bad-code', message: 'That sign-up code is not right. Ask the person who runs this site for it.' }, 403);
      if (!USERNAME.test(username)) return badUsername(c);
      const weak = passwordProblem(password, username);
      if (weak) return c.json({ error: 'weak-password', message: weak }, 400);
      if (o.store.byUsername(username)) return c.json({ error: 'username-taken', message: 'That username is taken: choose another.' }, 409);
      const hash = await hashPassword(password, cost);
      let user: User;
      try { user = o.store.createUser(username, now(), { username, hash }); } catch {
        return c.json({ error: 'username-taken', message: 'That username is taken: choose another.' }, 409);
      }
      startSession(c, user, 'password');
      log({ at: stamp(), msg: 'account created', user: user.id });
      return c.json({ user: publicUser(user) }, 201);
    });

    app.post('/auth/password/sign-in', async (c) => {
      const f = await readForm(c);
      if (!f.ok) return f.res;
      const username = normalUsername(text(f.data.username, 64)), password = text(f.data.password);
      const wait = signInWait(c, username);
      if (wait) return tooMany(c, wait);
      const row = USERNAME.test(username) ? o.store.byUsername(username) : undefined;
      const ok = await verifyPassword(password, row?.hash ?? await dummyHash());
      const user = ok && row ? o.store.user(row.user_id) : undefined;
      if (!user) return wrongPair(c);
      if (outdated(row!.hash, cost)) o.store.setPassword(user.id, username, await hashPassword(password, cost), now());
      startSession(c, user, 'password');
      return c.json({ user: publicUser(user) });
    });

    app.post('/auth/password/reset', async (c) => {
      const f = await readForm(c);
      if (!f.ok) return f.res;
      const username = normalUsername(text(f.data.username, 64)), code = text(f.data.code, 64), password = text(f.data.password);
      const wait = signInWait(c, username, 'reset');
      if (wait) return tooMany(c, wait);
      const weak = passwordProblem(password, username);
      if (weak) return c.json({ error: 'weak-password', message: weak }, 400);
      const row = USERNAME.test(username) ? o.store.byUsername(username) : undefined;
      const stored = row ? o.store.reset(row.user_id, now()) : undefined;
      const match = sameSecret(hashCode(code), stored ?? 'none');
      const user = match && row ? o.store.user(row.user_id) : undefined;
      if (!user) return c.json({ error: 'bad-reset', message: 'That reset code is wrong or has run out. Ask for a new one.' }, 401);
      o.store.setPassword(user.id, username, await hashPassword(password, cost), now());
      o.store.clearReset(user.id);
      // A reset is for a password someone else may know: every session of this person ends.
      o.store.deleteSessionsOf(user.id);
      startSession(c, user, 'reset');
      log({ at: stamp(), msg: 'password reset', user: user.id });
      return c.json({ user: publicUser(user) });
    });
  }

  // The signed-in person's ways to sign in -------------------------------------------------------------------------------

  // (A pattern "/x/*" also matches "/x" itself, and /api/me answers people who are signed out.)
  app.use('/api/me/*', async (c, next) => {
    if (c.req.path.startsWith('/api/me/') && !c.get('user')) return signedOut(c);
    await next();
  });

  if (passwords) {
    app.put('/api/me/password', form, async (c) => {
      const u = c.get('user')!;
      const f = await readForm(c);
      if (!f.ok) return f.res;
      const mine = o.store.passwordOf(u.id);
      const username = mine?.username ?? normalUsername(text(f.data.username, 64));
      const wait = userLimit.take(mine ? username : `id:${u.id}`);
      if (wait) return tooMany(c, wait);
      const password = text(f.data.password);
      if (!mine && !USERNAME.test(username)) return badUsername(c);
      const weak = passwordProblem(password, username);
      if (weak) return c.json({ error: 'weak-password', message: weak }, 400);
      // A new password needs the current one, unless the person just signed in with a linked provider (forgotten).
      if (mine && !isFresh(c.get('sess')) && !(await verifyPassword(text(f.data.current), mine.hash))) {
        return c.json({ error: 'wrong-password', message: 'Your current password is not right.' }, 403);
      }
      if (!o.store.setPassword(u.id, username, await hashPassword(password, cost), now())) {
        return c.json({ error: 'username-taken', message: 'That username is taken: choose another.' }, 409);
      }
      o.store.clearReset(u.id);
      o.store.deleteSessionsOf(u.id, c.get('session') ?? '');
      if (!mine) o.store.setName(u.id, username);
      log({ at: stamp(), msg: mine ? 'password changed' : 'password added', user: u.id });
      return c.json({ user: { ...publicUser(o.store.user(u.id)!), username } });
    });
  }

  app.post('/api/me/links/:provider', async (c) => {
    const u = c.get('user')!, id = c.req.param('provider');
    if (id === 'dev' && o.devLogin) {
      const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
      if (!name) return c.json({ error: 'bad-request', message: 'Send {"name": "..."}.' }, 400);
      const r = o.store.link(u.id, 'dev', name.toLowerCase(), now());
      return r === 'ok' ? c.json({ linked: 'dev' }) : linkRefused(c, r);
    }
    const p = byId.get(id);
    if (!p) return c.json({ error: 'not-found', message: 'There is no such way to sign in here.' }, 404);
    return c.json({ url: startProvider(c, p, 'link', u.id).toString() });
  });
  const linkRefused = (c: Context, r: 'taken' | 'other') => r === 'taken'
    ? c.json({ error: 'link-taken', message: 'That account already signs in someone else here. Nothing changed.' }, 409)
    : c.json({ error: 'link-other', message: 'Your account already has another one linked. Unlink it first.' }, 409);

  app.delete('/api/me/links/:provider', (c) => {
    const u = c.get('user')!;
    const r = o.store.unlink(u.id, c.req.param('provider'));
    if (r === 'none') return c.json({ error: 'not-found', message: 'That is not linked to your account.' }, 404);
    if (r === 'last') return c.json({ error: 'last-way', message: 'This is your only way to sign in: add another one first.' }, 409);
    log({ at: stamp(), msg: 'unlink', provider: c.req.param('provider'), user: u.id });
    return c.body(null, 204);
  });

  // Diagrams ------------------------------------------------------------------------------------------------------------

  const signedOut = (c: Context) => c.json({ error: 'signed-out', message: 'Sign in to keep diagrams online.' }, 401);
  const notFound = (c: Context) => c.json({ error: 'not-found', message: 'There is no such diagram in your account.' }, 404);

  app.use('/api/diagrams/*', guard);
  async function guard(c: Context<Env>, next: () => Promise<void>) {
    const u = c.get('user');
    if (!u) return signedOut(c);
    const wait = limiter.take(u.id);
    if (wait) { c.header('Retry-After', String(wait)); return c.json({ error: 'rate-limited', message: `Too many requests: try again in ${wait} s.` }, 429); }
    if ((c.req.method === 'POST' || c.req.method === 'PUT') && !/^application\/json\b/i.test(c.req.header('content-type') ?? '')) {
      return c.json({ error: 'not-json', message: 'Send the body as application/json.' }, 415);
    }
    await next();
  }
  const limit = bodyLimit({ maxSize: MAX_BODY, onError: (c) => c.json({ error: 'too-large', message: `A diagram can be at most ${LIMITS.bytes / 1024} KB.` }, 413) });

  /** The body's diagram, checked by the file format, as its canonical text. */
  async function readDiagram(c: Context): Promise<{ ok: true; title: string; body: string; base: unknown } | { ok: false; res: Response }> {
    let data: unknown;
    try { data = await c.req.json(); } catch { return { ok: false, res: c.json({ error: 'bad-request', message: 'The body is not JSON.' }, 400) }; }
    if (!data || typeof data !== 'object' || !('diagram' in data)) return { ok: false, res: c.json({ error: 'bad-request', message: 'Send {"diagram": ...}.' }, 400) };
    const r = parseDiagram((data as { diagram: unknown }).diagram);
    if (!r.ok) return { ok: false, res: c.json({ error: 'bad-diagram', message: 'This is not a valid diagram.', errors: r.errors.slice(0, 10) }, 400) };
    const body = serializeDiagram(r.diagram);
    if (Buffer.byteLength(body) > LIMITS.bytes) return { ok: false, res: c.json({ error: 'too-large', message: `A diagram can be at most ${LIMITS.bytes / 1024} KB.` }, 413) };
    return { ok: true, title: r.diagram.title, body, base: (data as { base?: unknown }).base };
  }

  // Guest management uses a separate HttpOnly cookie. The public URL only grants read access.
  const shareLimit = new Limiter({ burst: 120, perMinute: 30 }, now);
  function shareOwner(c: Context<Env>, initialize = false) {
    const user = c.get('user');
    if (user) return 'user:' + user.id;
    const name = 'archboard_shares';
    let token = getCookie(c, name, prefix);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      if (!initialize) return null;
      token = randomBytes(32).toString('base64url');
      setCookie(c, name, token, { prefix, path: '/', httpOnly: true, secure, sameSite: 'Strict', maxAge: 365 * DAY / 1000 });
    }
    return 'guest:' + hashToken(token);
  }

  const unavailable = (c: Context) => c.json({ error: 'not-found', message: 'This link was revoked or does not exist.' }, 404);
  app.get('/api/shares', (c) => c.json({ shares: o.store.shares(shareOwner(c, true)!) }));
  app.get('/api/shares/:id', (c) => {
    const body = o.store.sharedBody(c.req.param('id'));
    return body ? c.body(body, 200, { 'Content-Type': 'application/json' }) : unavailable(c);
  });
  app.post('/api/shares', limit, async (c) => {
    const owner = shareOwner(c);
    if (!owner) return c.json({ error: 'cookies', message: 'Allow site cookies and reopen Share diagram to manage your links.' }, 403);
    const wait = shareLimit.take(clientIp(c));
    if (wait) {
      c.header('Retry-After', String(wait));
      return c.json({ error: 'rate-limited', message: `Please try again in ${wait} seconds.` }, 429);
    }
    if (!/^application\/json\b/i.test(c.req.header('content-type') ?? '')) return c.json({ error: 'not-json' }, 415);
    const d = await readDiagram(c);
    if (!d.ok) return d.res;
    if (!JSON.parse(d.body).nodes.length) return c.json({ error: 'empty', message: 'Add a block before sharing.' }, 400);
    const row = o.store.publish(owner, c.get('user')?.id ?? null, d.title, d.body, hashToken(d.body), now());
    if (!row) return c.json({ error: 'full', message: 'You have 100 active links. Revoke an old link to create another.' }, 409);
    return c.json(row, 201);
  });
  app.delete('/api/shares/:id', (c) => {
    const owner = shareOwner(c);
    return owner && o.store.revoke(owner, c.req.param('id')) ? c.body(null, 204) : unavailable(c);
  });

  app.get('/api/diagrams', (c) => c.json({ diagrams: o.store.list(c.get('user')!.id), max: MAX_DIAGRAMS }));

  app.post('/api/diagrams', limit, async (c) => {
    const u = c.get('user')!;
    const d = await readDiagram(c);
    if (!d.ok) return d.res;
    if (o.store.count(u.id) >= MAX_DIAGRAMS) return c.json({ error: 'full', message: `You have ${MAX_DIAGRAMS} diagrams online, the most there can be. Delete some first.` }, 409);
    const row = o.store.create(u.id, d.title, d.body, now());
    return c.json({ id: row.id, title: row.title, version: row.version, updated: row.updated }, 201);
  });

  app.get('/api/diagrams/:id', (c) => {
    const doc = o.store.get(c.get('user')!.id, c.req.param('id'));
    if (!doc) return notFound(c);
    const { body, ...row } = doc;
    return c.json({ ...row, diagram: JSON.parse(body) });
  });

  app.put('/api/diagrams/:id', limit, async (c) => {
    const u = c.get('user')!, id = c.req.param('id');
    const d = await readDiagram(c);
    if (!d.ok) return d.res;
    if (!Number.isInteger(d.base) || (d.base as number) < 1) return c.json({ error: 'bad-request', message: 'Send the version the change was made to as "base".' }, 400);
    const t = now();
    if (o.store.replace(u.id, id, d.base as number, d.title, d.body, t)) return c.json({ version: (d.base as number) + 1, updated: t });
    const cur = o.store.get(u.id, id);
    if (!cur) return notFound(c);
    const { body, ...row } = cur;
    return c.json({ error: 'conflict', message: 'This diagram was changed somewhere else.', current: { ...row, diagram: JSON.parse(body) } }, 409);
  });

  app.delete('/api/diagrams/:id', (c) => (o.store.remove(c.get('user')!.id, c.req.param('id')) ? c.body(null, 204) : notFound(c)));

  app.all('/api/*', (c) => c.json({ error: 'not-found' }, 404));
  app.onError((e, c) => {
    log({ at: stamp(), msg: 'error', error: String((e as Error).message ?? e).slice(0, 200) });
    return c.json({ error: 'server-error' }, 500);
  });
  return app;
}
