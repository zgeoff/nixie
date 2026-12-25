import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '@heynixie/v1-import/extension';
import type { StagedEvent, StagedMail } from './read-staged-mail.ts';
import type { V1Mail } from './types.ts';

interface Compared {
  readonly mail: Pick<V1Mail, 'shortID'>;
  readonly wanted: readonly ImportRecord[];

  // the bytes of each attachment in v1, or null for one that v1 didn't keep
  readonly contents: readonly (Uint8Array | null)[];
  readonly staged: StagedMail;
}

// Compares what the import wanted to write for a mail with what is staged. No mismatch says a mail's
// words, only its short ID.
export function collectMailMismatches(compared: Compared): readonly Mismatch[] {
  const what = `mail ${compared.mail.shortID}`;
  const events = compared.staged.events;

  const wanted = compared.wanted.map((record, index): StagedEvent => ({
    kind: record.kind,
    actorID: record.actorID,

    // Only the first event of a mail or a thread gives it its short ID.
    shortID: record.shortID ?? events[index]?.shortID ?? null,
    atMs: record.atMs,
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  }));

  const isWanted = Bun.deepEquals(events, wanted);

  const areFilesWanted = Bun.deepEquals(
    compared.staged.files.map((file) => file?.bytes ?? null),
    compared.contents,
  );

  return [
    ...(isWanted ? [] : [{ what, detail: 'its staged events are not the ones that v1 gives' }]),
    ...(areFilesWanted ? [] : [{ what, detail: 'its attachments differ from the ones v1 kept' }]),
  ];
}
