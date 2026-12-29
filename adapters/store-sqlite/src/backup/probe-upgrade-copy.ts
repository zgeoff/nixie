import { Database } from 'bun:sqlite';
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { z } from 'zod';
import { COPY_FILES } from '../write-store-copy.ts';
import { UPGRADE_COPY_COLUMN } from './constants.ts';

export function probeUpgradeCopy(folder: string): boolean {
  try {
    if (
      lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true ||
      readdirSync(folder).some((name) => name !== COPY_FILES.data && name !== COPY_FILES.apart)
    ) {
      return false;
    }

    const data = readCopyRows(join(folder, COPY_FILES.data), false);
    const keys = readCopyRows(join(folder, COPY_FILES.apart), true);

    return data.length === 1 && Bun.deepEquals(data, keys);
  } catch {
    return false;
  }
}

function readCopyRows(path: string, needsTag: boolean): unknown[] {
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true) {
    return [];
  }

  const db = new Database(path, { readonly: true });

  try {
    const tag = needsTag ? UPGRADE_COPY_COLUMN : '1';

    const rows = db
      .query(
        `select copy_id, taken_at_ms, seq, lines, apart_rows, ${tag} as upgrade_tag from ${COPY_MARK_TABLE}`,
      )
      .all();

    if (!needsTag || rows.length !== 1) {
      return rows;
    }

    const count = KEY_TABLES.reduce((total, table) => {
      const row = db.query(`select count(*) as total from ${table}`).get();

      return total + z.object({ total: z.number() }).parse(row).total;
    }, 0);

    const mark = z.object({ apart_rows: z.number() }).parse(rows[0]);

    return mark.apart_rows === count ? rows : [];
  } finally {
    db.close();
  }
}
