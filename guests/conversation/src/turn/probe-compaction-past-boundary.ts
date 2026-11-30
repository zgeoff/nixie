import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { SessionPoint } from '@heynixie/wire/guest';

// Whether the turn can't safely resume the session: its transcript holds a compaction after the
// entry the turn resumes at, or is there and can't be read. A resume there drops the boundary or
// continues from a summary that the event log never holds, so the step rebuilds the session.
export async function probeCompactionPastBoundary(
  configDir: string,
  point: SessionPoint,
): Promise<boolean> {
  const path = await readTranscriptPath(configDir, point.sessionID);

  if (path === null) {
    return false;
  }

  const text = await Bun.file(path)
    .text()
    .catch(() => null);

  return text === null || isCompactedAfter(parseTranscript(text), point.messageID);
}

async function readTranscriptPath(configDir: string, sessionID: string): Promise<string | null> {
  const projects = join(configDir, 'projects');

  const folders = await readdir(projects).catch(() => []);

  const paths = folders.map((folder) => join(projects, folder, `${sessionID}.jsonl`));

  const found = await Promise.all(paths.map((path) => Bun.file(path).exists()));

  return paths.find((_, index) => found[index] === true) ?? null;
}

interface TranscriptEntry {
  readonly uuid?: unknown;
  readonly type?: unknown;
  readonly subtype?: unknown;
}

function isCompactedAfter(entries: readonly TranscriptEntry[], messageID: string): boolean {
  const index = entries.findIndex((entry) => entry.uuid === messageID);

  if (index === -1) {
    return false;
  }

  return entries
    .slice(index + 1)
    .some((entry) => entry.type === 'system' && entry.subtype === 'compact_boundary');
}

function parseTranscript(text: string): readonly TranscriptEntry[] {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .flatMap((line): TranscriptEntry[] => {
      try {
        const entry: unknown = JSON.parse(line);

        return typeof entry === 'object' && entry !== null ? [entry] : [];
      } catch {
        return [];
      }
    });
}
