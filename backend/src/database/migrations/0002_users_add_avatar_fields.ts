import type { DatabaseMigration } from './types.js';
import { checksumSql } from './checksum.js';

const MIGRATION_SQL = `
ALTER TABLE users ADD COLUMN avatar_mode TEXT NOT NULL DEFAULT 'none' CHECK(avatar_mode IN ('none','upload','gravatar'));
ALTER TABLE users ADD COLUMN avatar_filename TEXT;
ALTER TABLE users ADD COLUMN gravatar_hash TEXT;
ALTER TABLE users ADD COLUMN avatar_updated_at TEXT;
`;

export const migration: DatabaseMigration = {
  id: '0002_users_add_avatar_fields',
  appVersion: '1.10.0',
  checksum: checksumSql(MIGRATION_SQL),
  async up(database) {
    const columns = await database.all<Array<{ name: string }>>('PRAGMA table_info(users)');
    const existing = new Set(columns.map((c) => c.name));

    if (!existing.has('avatar_mode')) {
      await database.exec(
        "ALTER TABLE users ADD COLUMN avatar_mode TEXT NOT NULL DEFAULT 'none' CHECK(avatar_mode IN ('none','upload','gravatar'));"
      );
    }
    if (!existing.has('avatar_filename')) {
      await database.exec('ALTER TABLE users ADD COLUMN avatar_filename TEXT;');
    }
    if (!existing.has('gravatar_hash')) {
      await database.exec('ALTER TABLE users ADD COLUMN gravatar_hash TEXT;');
    }
    if (!existing.has('avatar_updated_at')) {
      await database.exec('ALTER TABLE users ADD COLUMN avatar_updated_at TEXT;');
    }
  },
};
