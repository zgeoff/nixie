import { isRecord } from '@zgeoff/std';
import type { NixieClient } from '../../../system/types.ts';
import { writeBlobDownload } from '../../../system/utils/write-blob-download.ts';

export interface CallLog {
  readonly record: (event: string, levels?: unknown) => void;
  readonly mark: () => void;
  readonly readMarkCount: () => number;
  readonly write: () => void;
}

const MOST_ENTRIES = 30_000;

const LEVELS = new Set(['mic', 'threshold', 'output', 'gain', 'target', 'queued', 'detected']);

// The last playback events of a call, which you can save. Only times, volume levels and fixed event
// names get in, so it holds no sound and no words.
export function createCallLog(now: NixieClient['now']): CallLog {
  const startedAtMs = now();
  const entries: object[] = [];
  let markCount = 0;

  const record = (event: string, measured?: unknown): void => {
    const known = isRecord(measured) ? measured : {};

    const levels = Object.fromEntries(
      Object.entries(known).filter(
        ([name, value]) =>
          LEVELS.has(name) && (typeof value === 'number' || typeof value === 'boolean'),
      ),
    );

    if (entries.length >= MOST_ENTRIES) {
      entries.splice(0, 1000);
    }

    // The device's clock can step back, such as when it syncs its time.
    const elapsedMs = Math.max(0, Math.round(now() - startedAtMs));

    entries.push({ elapsedMs, event, ...levels });
  };

  return {
    record,
    mark: () => {
      record('marker');

      markCount += 1;
    },
    readMarkCount: () => markCount,
    write: () => {
      const blob = new Blob([JSON.stringify(entries)], { type: 'application/json' });

      writeBlobDownload(blob, `nixie-call-${String(now())}.json`);
    },
  };
}
