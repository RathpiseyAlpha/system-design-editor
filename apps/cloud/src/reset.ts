// The instructor's password reset (SPEC section 8.4, decision 59), built to dist/reset-password.js. There is no email
// service, so a person who forgot their password asks the instructor, who runs this on the server:
//   docker exec archboard-cloud node --disable-warning=ExperimentalWarning dist/reset-password.js <username>
// It prints a one-time code that works for an hour. The person opens the sign-in page, chooses "Forgot your password?",
// and types their username, the code and a new password. Only a hash of the code is kept; a new code replaces an older
// one; using it ends every session of that person. (Someone who linked GitHub or Google can also sign in with it and set
// a new password themselves.)
import { resolve } from 'node:path';
import { Store } from './db.ts';
import { hashCode, newResetCode, normalUsername } from './passwords.ts';

const HOUR = 3_600_000;
const name = process.argv[2];
if (!name || process.argv.length !== 3) {
  console.error('Usage: node dist/reset-password.js <username>');
  process.exit(2);
}
const store = new Store(resolve(process.env.ARCHBOARD_DB ?? 'data/archboard.db'));
try {
  const username = normalUsername(name);
  const row = store.byUsername(username);
  if (!row) {
    console.error(`There is no account with the username "${username}". (Accounts made only with GitHub or Google have no username.)`);
    process.exitCode = 1;
  } else {
    const code = newResetCode(), until = Date.now() + HOUR;
    store.setReset(row.user_id, hashCode(code), until);
    console.log(`One-time reset code for ${username}: ${code}`);
    console.log(`It works once, until ${new Date(until).toISOString().slice(11, 16)} UTC (one hour). On the sign-in page, choose`);
    console.log('"Forgot your password?" and type the username, this code and a new password.');
  }
} finally {
  store.close();
}
