import { Database } from 'bun:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Readers of the files a run leaves in its folder: the library's `pi.db`, nixie's `nixie.db` and
// the line files the host appends to.
export interface StoredEntry {
  readonly id: number;
  readonly kind: string;
  readonly model?: readonly {
    readonly stopReason?: string;
    readonly isError?: boolean;
    readonly toolName?: string;
    readonly usage?: { readonly input?: number; readonly output?: number };
    readonly content?: unknown;
  }[];
}

export function readEntries(folder: string): StoredEntry[] {
  if (!existsSync(join(folder, 'pi.db'))) {
    return [];
  }

  const db = new Database(join(folder, 'pi.db'), { readonly: true });

  try {
    return db
      .query<{ id: number; record: string }, []>('SELECT id, record FROM entries ORDER BY id')
      .all()
      .map((row): StoredEntry => ({ ...JSON.parse(row.record), id: row.id }));
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export function describeEntry(entry: StoredEntry): string {
  const [message] = entry.model ?? [];
  const kind = entry.kind.replace('pi.', '');

  if (message?.stopReason !== undefined) {
    return `${kind}(${message.stopReason})`;
  }

  if (entry.kind === 'pi.tool-result') {
    return `result(${message?.toolName ?? '?'}${message?.isError === true ? ' error' : ''})`;
  }

  return kind;
}

export function describeEntries(folder: string): string {
  return readEntries(folder).map(describeEntry).join(' ');
}

// Whether the library's file holds a partial answer: a document change with the answer's opening words.
export function hasStoredPartial(folder: string): boolean {
  if (!existsSync(join(folder, 'pi.db'))) {
    return false;
  }

  const db = new Database(join(folder, 'pi.db'), { readonly: true });

  try {
    const row = db
      .query<{ n: number }, []>("SELECT count(*) AS n FROM document_revisions WHERE content LIKE '%I will look%'")
      .get();

    return (row?.n ?? 0) > 0;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

export function readCopiedIDs(folder: string): number[] {
  const db = new Database(join(folder, 'nixie.db'), { readonly: true });

  try {
    return db.query<{ entry_id: number }, []>('SELECT entry_id FROM spike_copied ORDER BY entry_id').all().map((row) => row.entry_id);
  } finally {
    db.close();
  }
}

export function countMissing(folder: string): number {
  const copied = new Set(readCopiedIDs(folder));

  return readEntries(folder).filter((entry) => !copied.has(entry.id)).length;
}

export function readLines(path: string): string[] {
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : [];
}

export function readLastLine(path: string): string {
  return readLines(path).at(-1) ?? '';
}
