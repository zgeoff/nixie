import type { ReadTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { isVersionTextShown } from '../decide/is-version-text-shown.ts';
import { noteIDInput } from '../inputs/note-id-input.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import { pickVersionKind } from '../reads/pick-version-kind.ts';
import { readVersionContent } from '../reads/read-version-content.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NotebookContext, NotebookScope } from '../types.ts';
import type { HiddenVersionView, VersionView } from '../views/note-view-schema.ts';
import { hiddenVersionViewSchema, versionViewSchema } from '../views/note-view-schema.ts';

const versionList = z.array(z.union([versionViewSchema, hiddenVersionViewSchema]));

const versionsOutput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('found'), versions: versionList }),
  z.strictObject({ kind: z.literal('not-found') }),
]);

// Every version of a note, oldest first. Whoever may see the note sees each of its versions. A
// version that was private shows anyone but the assistant only its number, time and author, and its
// event is not opened. The assistant reaches it as a tool, and the owner's app reads it too.
export function buildReadVersions(context: NotebookContext) {
  return context.kit.operation({
    description:
      'Lists every version of a note, oldest first, each with the text you may read. Use it to see how a note changed, or to find words that a later edit took out. To read the note as it is now, use notebook_read.',
    input: noteIDInput,
    output: versionsOutput,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the versions of a note', fields: [] }),
    isPrivate: (_input, output) =>
      output.kind === 'found' &&
      output.versions.some((version) => 'isPrivate' in version && version.isPrivate),
    apply: async (tx, input) => {
      const output = await readVersions(tx, input.noteID, context.isAssistant(tx.action.actor.id));

      return done(output);
    },
  });
}

type VersionsOutput = z.infer<typeof versionsOutput>;

async function readVersions(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<VersionsOutput> {
  const note = await readVisibleNote(tx, noteID, isAssistant);

  if (note === undefined) {
    return { kind: 'not-found' };
  }

  const heads = await NOTEBOOK_NOTES.history(tx, { type: 'notebook.note', id: note.noteID });

  const privacy = await tx.db
    .selectFrom('notebook_version_privacy')
    .select(['event_id', 'is_private'])
    .where('note_id', '=', note.noteID)
    .execute();

  const privateEvents = new Set(
    privacy.filter((row) => row.is_private === 1).map((row) => row.event_id),
  );

  const versions: (VersionView | HiddenVersionView)[] = [];

  for (const head of heads) {
    const isPrivate = privateEvents.has(head.eventID);
    const shown = { version: head.version, atMs: head.atMs, actorID: head.actorID };

    if (note.state !== 'forgotten' && !isVersionTextShown(isAssistant, note.state, isPrivate)) {
      versions.push(shown);
      continue;
    }

    const kind = pickVersionKind(head.version, heads[0]?.version ?? head.version);

    const content =
      note.state === 'forgotten'
        ? null
        : await readVersionContent(tx, { eventID: head.eventID, kind });

    versions.push({
      ...shown,
      eventID: head.eventID,
      isPrivate,
      title: content?.title ?? null,
      body: content?.body ?? null,
      tags: content === null ? null : [...content.tags],
    });
  }

  return { kind: 'found', versions };
}
