import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDataFilePath } from '../data/get-data-file-path';
import { startWriter } from '../writer/start-writer';
import { getWALPath } from './get-wal-path';

// A start on an empty folder writes both databases, so each holds frames in its WAL file.
async function setupTest() {
  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-wal-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const writer = await startWriter({ dataDir });

  onTestFinished(() => writer.stop());

  return { dataDir };
}

test.each(['nixie.db', 'keys.db'] as const)(
  'it names the write-ahead log file that SQLite keeps beside %s',
  async (file) => {
    const ctx = await setupTest();

    const header = await Bun.file(getWALPath(getDataFilePath(ctx.dataDir, file)))
      .slice(0, 4)
      .arrayBuffer();

    // SQLite starts a WAL file with one of these magic numbers, and a database file with the text
    // "SQLite format 3", so the header tells the WAL from the database it belongs to.
    expect(new DataView(header).getUint32(0)).toBeOneOf([0x37_7f_06_82, 0x37_7f_06_83]);
  },
);
