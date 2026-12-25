import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { z } from 'zod';
import { READS_NOTES, VERSIONS_PER_PAGE } from '../../constants.ts';
import { versionsInput } from '../../inputs/versions-input.ts';
import type { VersionsInput } from '../../inputs/versions-input.ts';
import { pickVersionFacts } from '../../notes/pick-version-facts.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { buildReader } from '../../reads/build-reader.ts';
import { isNoteShown } from '../../reads/is-note-shown.ts';
import { readNoteContent } from '../../reads/read-note-contents.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NotebookParts, NotebookScope } from '../../types.ts';

const listedVersion = z.strictObject({
  version: z.int(),
  atMs: field.time(),
  actorID: z.string(),

  // the thread that wrote it, in the app's words
  writer: z.string().nullable(),
  model: z.string().nullable(),
  characters: z.int().nullable(),
});

const versionsOutput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('versions'),
    noteID: noteIDSchema,
    isPrivate: z.boolean(),
    versions: z.array(listedVersion),

    // what to pass as after for the older versions, or null after the last
    next: z.int().nullable(),
  }),
  z.strictObject({ kind: z.literal('private'), noteID: noteIDSchema }),
]);

type VersionsOutput = z.infer<typeof versionsOutput>;

type VersionsRefusal = z.infer<typeof noteRefusals.notFound>;

// It opens the current version alone, to know that the note can be read, so a long history costs no
// more than a short one.
export function buildVersions(
  parts: NotebookParts,
): Operation<NotebookScope, VersionsInput, VersionsOutput, VersionsRefusal> {
  return {
    description:
      'Lists the versions of a note, newest first, 50 a page, each with its time, who wrote it, the model that wrote it and its length in characters. Use it to see how a note changed, or to find the version to read with notebook_read. When next is not null, older versions are left.',
    input: versionsInput,
    content: [],
    output: versionsOutput,
    refusal: noteRefusals.notFound,
    describeRefusal: describeNoteRefusal,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'List the versions of a note', fields: [] }),
    isPrivate: (_input, output) => output.kind === 'versions' && output.isPrivate,
    apply: async (tx, input) => {
      const note = await readNoteRow(tx, input.noteID);

      if (note === null) {
        return refuse({ kind: 'not-found' });
      }

      const noteID = toNoteID(note.noteID);

      if (!isNoteShown(buildReader(parts, tx.action, input.showPrivate), note)) {
        return done({ kind: 'private', noteID });
      }

      if ((await readNoteContent(tx, note.noteID)) === null) {
        return refuse({ kind: 'not-found' });
      }

      let select = tx.db
        .selectFrom('notebook_note_versions')
        .select(['version', 'at_ms', 'actor_id', 'clear_json'])
        .where('item_id', '=', note.noteID)
        .orderBy('version', 'desc')
        .limit(VERSIONS_PER_PAGE + 1);

      if (input.after !== undefined) {
        select = select.where('version', '<', input.after);
      }

      const found = await select.execute();

      const page = found
        .slice(0, VERSIONS_PER_PAGE)
        .map((row) => ({ row, facts: pickVersionFacts(row.clear_json) }));

      const writers = await readWriters(
        tx,
        parts,
        tx.action,
        page.map((version) => version.facts.threadID),
      );

      return done({
        kind: 'versions',
        noteID,
        isPrivate: note.isPrivate,
        versions: page.map((version) => ({
          version: version.row.version,
          atMs: version.row.at_ms,
          actorID: version.row.actor_id,
          writer: writers.get(version.facts.threadID) ?? null,
          model: version.facts.model,
          characters: version.facts.characters,
        })),
        next: found.length > VERSIONS_PER_PAGE ? (page.at(-1)?.row.version ?? null) : null,
      });
    },
  };
}

// Each thread's words once, however many versions it wrote.
async function readWriters(
  tx: ReadTx<NotebookScope>,
  parts: Pick<NotebookParts, 'describeRecord'>,
  action: ActionOrigin,
  threadIDs: readonly (string | null)[],
): Promise<ReadonlyMap<string | null, string | null>> {
  const writers = new Map<string | null, string | null>();

  for (const threadID of new Set(threadIDs)) {
    if (threadID !== null) {
      const thread = { type: THREAD_SUBJECT_TYPE, id: threadID };

      const words = await parts.describeRecord(tx.wired, action, thread);

      writers.set(threadID, words);
    }
  }

  return writers;
}
