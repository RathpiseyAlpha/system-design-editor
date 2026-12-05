import { open, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const destination = process.argv[2];
if (!destination || process.argv.length !== 3) {
  console.error('Usage: node backup.mjs <new-backup-file>');
  process.exit(2);
}

const source = new DatabaseSync(resolve(process.env.ARCHBOARD_DB ?? 'data/archboard.db'), { readOnly: true, timeout: 5000 });
try {
  const target = resolve(destination);
  // Reserve a new file before opening it as SQLite. A backup cannot overwrite an earlier backup or the live database.
  const file = await open(target, 'wx', 0o600);
  await file.close();
  try {
    await backup(source, target);
    const restored = new DatabaseSync(target, { readOnly: true });
    try {
      if (Object.values(restored.prepare('PRAGMA quick_check').get())[0] !== 'ok') throw new Error('The backup failed SQLite verification.');
    } finally {
      restored.close();
    }
    console.log('SQLite backup written and verified.');
  } catch (issue) {
    await unlink(target).catch(() => {});
    throw issue;
  }
} finally {
  source.close();
}
