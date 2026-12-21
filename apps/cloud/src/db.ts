// The cloud service's data (SPEC section 8.4): people, the ways they sign in, their sessions and their diagrams, in one
// SQLite file through Node's own `node:sqlite` (no native package to build). Only what sign-in needs is kept about a
// person: a display name; for each linked provider, the provider and its id for them; for an app account, a username and
// a scrypt hash of the password (decision 59). No email, no picture, no password in the clear.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';

export interface User { id: string; name: string; created: number }
export interface Session { user_id: string; expires: number; via: string; started: number }
export interface DiagramRow { id: string; title: string; version: number; updated: number; created: number; bytes: number }
export interface DiagramDoc extends DiagramRow { body: string }
export type LinkResult = 'ok' | 'taken' | 'other';

/** Long random ids (128 bits): never a counter, so one person's ids say nothing about anyone else's. */
export const newId = () => randomBytes(16).toString('base64url');

// Each entry moves the database one version up. They run with foreign keys off (SQLite's way to rebuild a table), and a
// version is only kept when `PRAGMA foreign_key_check` finds nothing wrong.
const SCHEMA = [
  // 1: the first schema (decision 41): one provider sign-in per person.
  `CREATE TABLE users (
     id TEXT PRIMARY KEY, provider TEXT NOT NULL, subject TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL,
     UNIQUE (provider, subject));
   CREATE TABLE sessions (
     hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE TABLE diagrams (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL,
     body TEXT NOT NULL, version INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
   CREATE INDEX diagrams_user ON diagrams(user_id, updated);`,
  // 2: app accounts (decision 59). A person has any number of ways to sign in: linked providers in `identities` (one per
  // provider) and at most one username and password. Every existing sign-in becomes an identity of the same person.
  `CREATE TABLE users_new (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL);
   INSERT INTO users_new (id, name, created) SELECT id, name, created FROM users;
   CREATE TABLE identities (
     provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created INTEGER NOT NULL, PRIMARY KEY (provider, subject), UNIQUE (user_id, provider));
   INSERT INTO identities (provider, subject, user_id, created) SELECT provider, subject, id, created FROM users;
   DROP TABLE users;
   ALTER TABLE users_new RENAME TO users;
   CREATE TABLE passwords (
     user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, username TEXT NOT NULL UNIQUE, hash TEXT NOT NULL,
     updated INTEGER NOT NULL);
   CREATE TABLE resets (
     user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, expires INTEGER NOT NULL);
   ALTER TABLE sessions ADD COLUMN via TEXT NOT NULL DEFAULT '';
   ALTER TABLE sessions ADD COLUMN started INTEGER NOT NULL DEFAULT 0;`,
  // 3: immutable snapshots. Guest ownership is a hash of a private cookie, independent of the viewer URL.
  `CREATE TABLE shares (
     id TEXT PRIMARY KEY, owner TEXT NOT NULL, user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
     title TEXT NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL,
     UNIQUE(owner, digest));
   CREATE INDEX shares_by_owner ON shares(owner, created);`,
];
/** The schema version this code writes (for tests and the reset tool). */
export const SCHEMA_VERSION = SCHEMA.length;
/** The first schema, for tests that start from an old database. */
export const SCHEMA_1 = SCHEMA[0]!;

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA busy_timeout = 5000;');
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    const at = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (at > SCHEMA.length) throw new Error(`The database is schema ${at}, newer than this service (${SCHEMA.length}).`);
    this.db.exec('PRAGMA foreign_keys = OFF;');
    for (let v = at; v < SCHEMA.length; v++) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(SCHEMA[v]!);
        if (this.db.prepare('PRAGMA foreign_key_check').all().length) throw new Error(`Schema ${v + 1} left rows pointing at nothing.`);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  close() { this.db.close(); }

  shares(owner: string) {
    return this.db.prepare('SELECT id, title, created FROM shares WHERE owner = ? ORDER BY created DESC').all(owner);
  }

  publish(owner: string, userId: string | null, title: string, body: string, digest: string, created: number) {
    return this.tx(() => {
      const existing = this.db.prepare('SELECT id, title, created FROM shares WHERE owner = ? AND digest = ?').get(owner, digest);
      if (existing) return existing;
      if (this.shares(owner).length >= 100) return null;
      const id = newId();
      this.db.prepare('INSERT INTO shares (id, owner, user_id, title, body, digest, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, owner, userId, title, body, digest, created);
      return { id, title, created };
    });
  }

  sharedBody(id: string) {
    return (this.db.prepare('SELECT body FROM shares WHERE id = ?').get(id) as { body: string } | undefined)?.body;
  }

  revoke(owner: string, id: string) {
    return this.db.prepare('DELETE FROM shares WHERE owner = ? AND id = ?').run(owner, id).changes > 0;
  }

  private tx<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = work();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // People ------------------------------------------------------------------------------------------------------------

  user(id: string): User | undefined {
    return this.db.prepare('SELECT id, name, created FROM users WHERE id = ?').get(id) as User | undefined;
  }

  /** A new person, with their first way to sign in: a provider identity or a username and password hash. */
  createUser(name: string, now: number, first: { provider: string; subject: string } | { username: string; hash: string }): User {
    const user: User = { id: newId(), name, created: now };
    this.tx(() => {
      this.db.prepare('INSERT INTO users (id, name, created) VALUES (?, ?, ?)').run(user.id, name, now);
      if ('provider' in first) this.db.prepare('INSERT INTO identities (provider, subject, user_id, created) VALUES (?, ?, ?, ?)').run(first.provider, first.subject, user.id, now);
      else this.db.prepare('INSERT INTO passwords (user_id, username, hash, updated) VALUES (?, ?, ?, ?)').run(user.id, first.username, first.hash, now);
    });
    return user;
  }

  setName(id: string, name: string) {
    this.db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id);
  }

  /** Delete a person with every way they sign in, every session and every diagram (the foreign keys cascade). */
  deleteUser(id: string) {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  // Linked providers ----------------------------------------------------------------------------------------------------

  userByIdentity(provider: string, subject: string): User | undefined {
    return this.db.prepare('SELECT u.id, u.name, u.created FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.subject = ?')
      .get(provider, subject) as User | undefined;
  }

  /** The providers this person can sign in with, in a fixed order. */
  identities(userId: string): string[] {
    return (this.db.prepare('SELECT provider FROM identities WHERE user_id = ? ORDER BY provider').all(userId) as { provider: string }[]).map((r) => r.provider);
  }

  /**
   * Link a provider account to a person. `taken`: it already signs in someone else (nothing changes); `other`: this
   * person already has a different account of that provider (unlink it first). Linking the same one again is `ok`.
   */
  link(userId: string, provider: string, subject: string, now: number): LinkResult {
    return this.tx(() => {
      const owner = this.db.prepare('SELECT user_id FROM identities WHERE provider = ? AND subject = ?').get(provider, subject) as { user_id: string } | undefined;
      if (owner) return owner.user_id === userId ? 'ok' : 'taken';
      if (this.db.prepare('SELECT 1 FROM identities WHERE user_id = ? AND provider = ?').get(userId, provider)) return 'other';
      this.db.prepare('INSERT INTO identities (provider, subject, user_id, created) VALUES (?, ?, ?, ?)').run(provider, subject, userId, now);
      return 'ok';
    });
  }

  /** Unlink a provider, unless it is the person's last way to sign in. */
  unlink(userId: string, provider: string): 'ok' | 'last' | 'none' {
    return this.tx(() => {
      if (!this.db.prepare('SELECT 1 FROM identities WHERE user_id = ? AND provider = ?').get(userId, provider)) return 'none';
      if (this.waysIn(userId) <= 1) return 'last';
      this.db.prepare('DELETE FROM identities WHERE user_id = ? AND provider = ?').run(userId, provider);
      return 'ok';
    });
  }

  /** How many ways this person can sign in: each linked provider, and the password. */
  waysIn(userId: string): number {
    const ids = (this.db.prepare('SELECT count(*) AS n FROM identities WHERE user_id = ?').get(userId) as { n: number }).n;
    return ids + (this.passwordOf(userId) ? 1 : 0);
  }

  // App accounts: a username and a scrypt hash -------------------------------------------------------------------------

  byUsername(username: string): { user_id: string; hash: string } | undefined {
    return this.db.prepare('SELECT user_id, hash FROM passwords WHERE username = ?').get(username) as { user_id: string; hash: string } | undefined;
  }
  passwordOf(userId: string): { username: string; hash: string } | undefined {
    return this.db.prepare('SELECT username, hash FROM passwords WHERE user_id = ?').get(userId) as { username: string; hash: string } | undefined;
  }
  /** Give a person a username and password (false when the username is someone else's), or replace their hash. */
  setPassword(userId: string, username: string, hash: string, now: number): boolean {
    return this.tx(() => {
      const owner = this.byUsername(username);
      if (owner && owner.user_id !== userId) return false;
      this.db.prepare(`INSERT INTO passwords (user_id, username, hash, updated) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET hash = excluded.hash, updated = excluded.updated`).run(userId, username, hash, now);
      return true;
    });
  }

  // One-time reset codes (only their hash; one at a time per person) ------------------------------------------------------

  setReset(userId: string, hash: string, expires: number) {
    this.db.prepare('INSERT INTO resets (user_id, hash, expires) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET hash = excluded.hash, expires = excluded.expires')
      .run(userId, hash, expires);
  }
  /** The person's reset code, if it has not run out. */
  reset(userId: string, now: number): string | undefined {
    return (this.db.prepare('SELECT hash FROM resets WHERE user_id = ? AND expires > ?').get(userId, now) as { hash: string } | undefined)?.hash;
  }
  clearReset(userId: string) {
    this.db.prepare('DELETE FROM resets WHERE user_id = ?').run(userId);
  }

  // Sessions: only a hash of the token is stored, so a copy of the database signs no one in. -----------------------

  /** `via`: how the session was started (password, reset, or a provider id); `started`: when. */
  addSession(hash: string, userId: string, expires: number, via = '', started = 0) {
    this.db.prepare('INSERT INTO sessions (hash, user_id, expires, via, started) VALUES (?, ?, ?, ?, ?)').run(hash, userId, expires, via, started);
  }
  session(hash: string): Session | undefined {
    return this.db.prepare('SELECT user_id, expires, via, started FROM sessions WHERE hash = ?').get(hash) as Session | undefined;
  }
  extendSession(hash: string, expires: number) {
    this.db.prepare('UPDATE sessions SET expires = ? WHERE hash = ?').run(expires, hash);
  }
  deleteSession(hash: string) {
    this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash);
  }
  /** End every session of a person, except the one given (after a new password, the person's own stays). */
  deleteSessionsOf(userId: string, except = '') {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND hash <> ?').run(userId, except);
  }
  deleteExpiredSessions(now: number) {
    this.db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
    this.db.prepare('DELETE FROM resets WHERE expires <= ?').run(now);
  }

  // Diagrams: every query names the owner, so one person can never read or change another's. ------------------------

  list(userId: string): DiagramRow[] {
    return this.db.prepare('SELECT id, title, version, updated, created, length(CAST(body AS BLOB)) AS bytes FROM diagrams WHERE user_id = ? ORDER BY updated DESC').all(userId) as unknown as DiagramRow[];
  }
  count(userId: string): number {
    return (this.db.prepare('SELECT count(*) AS n FROM diagrams WHERE user_id = ?').get(userId) as { n: number }).n;
  }
  get(userId: string, id: string): DiagramDoc | undefined {
    return this.db.prepare('SELECT id, title, version, updated, created, length(CAST(body AS BLOB)) AS bytes, body FROM diagrams WHERE user_id = ? AND id = ?').get(userId, id) as DiagramDoc | undefined;
  }
  create(userId: string, title: string, body: string, now: number): DiagramRow {
    const id = newId();
    this.db.prepare('INSERT INTO diagrams (id, user_id, title, body, version, created, updated) VALUES (?, ?, ?, ?, 1, ?, ?)').run(id, userId, title, body, now, now);
    return { id, title, version: 1, updated: now, created: now, bytes: Buffer.byteLength(body) };
  }
  /** Replace a diagram only if it is still at `base`: true when it was replaced, false when someone saved in between. */
  replace(userId: string, id: string, base: number, title: string, body: string, now: number): boolean {
    const r = this.db.prepare('UPDATE diagrams SET title = ?, body = ?, version = version + 1, updated = ? WHERE user_id = ? AND id = ? AND version = ?').run(title, body, now, userId, id, base);
    return Number(r.changes) === 1;
  }
  remove(userId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM diagrams WHERE user_id = ? AND id = ?').run(userId, id).changes) === 1;
  }
}
