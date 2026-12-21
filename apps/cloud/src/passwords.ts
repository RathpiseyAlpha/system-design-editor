// App accounts (SPEC section 8.4, decision 59): a username and a password kept only as a slow, salted scrypt hash, from
// Node's own crypto (no package). The hash carries its own settings, so they can be raised later without a migration:
//   scrypt$<log2 N>$<r>$<p>$<salt, base64url>$<hash, base64url>
// N = 2^15, r = 8, p = 3 is one of OWASP's equal minimum settings (32 MiB, about 0.1 to 0.3 s a hash). The work runs on
// libuv's thread pool (the async call), never on the event loop, and at most four hashes run at once.
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

export interface Cost { log2N: number; r: number; p: number }
export const COST: Cost = { log2N: 15, r: 8, p: 3 };
const KEY_BYTES = 32;
const SALT_BYTES = 16;

// A small queue: four hashes at a time (the size of libuv's default pool), so a burst of sign-ins cannot take all memory.
const MAX_AT_ONCE = 4;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  running++;
  try { return await work(); } finally {
    running--;
    waiting.shift()?.();
  }
}

function derive(password: string, salt: Buffer, c: Cost): Promise<Buffer> {
  const N = 2 ** c.log2N;
  // Node refuses when 128 * N * r is over maxmem (32 MiB by default): leave room above the settings in use.
  const maxmem = 128 * N * c.r * 2;
  return slot(() => new Promise((ok, fail) => {
    scrypt(password.normalize('NFKC'), salt, KEY_BYTES, { N, r: c.r, p: c.p, maxmem }, (e, key) => (e ? fail(e) : ok(key)));
  }));
}

/** The stored form of a new password. */
export async function hashPassword(password: string, c: Cost = COST): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, c);
  return ['scrypt', c.log2N, c.r, c.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Whether `password` is the one `stored` was made from. A stored value that does not parse matches nothing. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$');
  const c = { log2N: Number(n), r: Number(r), p: Number(p) };
  if (kind !== 'scrypt' || !salt || !key || ![c.log2N, c.r, c.p].every((x) => Number.isInteger(x) && x > 0) || c.log2N > 20) return false;
  const want = Buffer.from(key, 'base64url');
  const got = await derive(password, Buffer.from(salt, 'base64url'), c);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Whether a stored hash was made with weaker settings than the current ones (it is redone at the next sign-in). */
export function outdated(stored: string, c: Cost = COST): boolean {
  const [, n, r, p] = stored.split('$');
  return Number(n) < c.log2N || Number(r) < c.r || Number(p) < c.p;
}

// What a username and a password may be --------------------------------------------------------------------------------

/** A username: 3 to 32 of a-z, 0-9, dot, underscore and hyphen, starting with a letter or digit; not case-sensitive. */
export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const normalUsername = (s: string) => s.trim().toLowerCase();

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
// The most common passwords long enough to pass the length rule (from public breach lists); a list this short only
// stops the obvious ones, which is what it is for.
const COMMON = new Set([
  '1234567890', '0123456789', '0987654321', '12345678910', '123456789a', 'a123456789', '1q2w3e4r5t', '1qaz2wsx3edc',
  'qwertyuiop', 'qwerty1234', 'qwerty12345', 'asdfghjkl1', 'zxcvbnm123', 'password12', 'password123', 'password1234',
  'passw0rd12', 'p@ssw0rd12', 'iloveyou12', 'abcdefghij', 'abcd123456', 'abc1234567', 'welcome123', 'letmein123',
  'admin12345', 'administrator', 'changeme123', 'football123', 'sunshine12', 'princess12', 'archboard1', 'archboard123',
]);

/** Why this password cannot be used, or null when it can. */
export function passwordProblem(password: string, username: string | null): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  const low = password.toLowerCase();
  if (username && low === username) return 'Your password cannot be your username.';
  if (COMMON.has(low) || /^(.)\1+$/.test(password)) return 'This password is too easy to guess: choose another.';
  return null;
}

// One-time reset codes (the instructor's reset, docs/cloud-deploy.md) -----------------------------------------------------

// No 0/O, 1/I/L: the code is read out or copied by hand. 12 of 31 letters and digits is about 59 bits.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newResetCode(): string {
  let s = '';
  for (let i = 0; i < 12; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
/** Reset codes are long random values, so a fast hash is enough (like session tokens): the database keeps only this. */
export const hashCode = (code: string) => createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
