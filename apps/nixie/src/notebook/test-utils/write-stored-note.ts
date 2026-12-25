import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';
import { writeTestNote } from './write-test-note.ts';
import type { TestNote } from './write-test-note.ts';

// Writes a note into a store that no nixie runs on, and returns its ID.
export async function writeStoredNote(
  store: InstalledStore,
  clock: Clock,
  note: TestNote,
): Promise<string> {
  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC' },
    deps: { clock, ids: systemIDs, log: throwHookFailure },
  });

  invariant(started.kind === 'started', `nixie did not start: ${started.kind}`);

  const written = await writeTestNote(started.nixie, note);

  await started.nixie.stop({ graceMs: 0 });

  invariant(written.kind === 'done', `the note write ended ${written.kind}`);

  return written.value.noteID;
}
