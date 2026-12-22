import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

interface ReplyCondition {
  readonly when?: (body: ScriptedBody) => boolean;
}

type NotebookScript = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'notebook' | 'retireNote' | 'forgetNote'
>;

export function buildNotebookReplies(
  script: NotebookScript,
  when: ReplyCondition,
): ScriptedReply[] {
  return [
    ...(script.notebook === undefined ? [] : buildNoteWrites(script.notebook, when)),
    ...(script.retireNote === undefined
      ? []
      : [{ ...when, toolUse: { name: 'notebook_retire', input: { noteID: script.retireNote } } }]),
    ...(script.forgetNote === undefined ? [] : buildNoteForget(script.forgetNote, when)),
  ];
}

// A note, a private note, and a link from the private note to the first. The link names each note
// by the result of the write that carried its title and its privacy, so a refused write, or a note from an earlier
// turn, never gets linked: the request fails instead.
function buildNoteWrites(
  notebook: NonNullable<NotebookScript['notebook']>,
  when: ReplyCondition,
): ScriptedReply[] {
  return [
    {
      ...when,
      toolUse: {
        name: 'notebook_write',
        input: { title: notebook.title, body: notebook.body, tags: ['verify'] },
      },
    },
    {
      ...when,
      toolUse: {
        name: 'notebook_write',
        input: { title: notebook.privateTitle, body: notebook.privateBody, isPrivate: true },
      },
    },
    {
      ...when,
      toolUse: {
        name: 'notebook_link',
        input: (body: ScriptedBody) => ({
          fromNoteID: getWrittenNoteID(body, notebook.privateTitle, true),
          to: { kind: 'note', noteID: getWrittenNoteID(body, notebook.title, false) },
          type: 'cites',
          reason: 'the private note rests on it',
        }),
      },
    },
  ];
}

const writtenSchema = z.looseObject({ noteID: z.string() });

function getWrittenNoteID(body: ScriptedBody, title: string, isPrivate: boolean): string {
  const write = collectToolResults(body, 'notebook_write').findLast(
    (result) =>
      result.input['title'] === title && (result.input['isPrivate'] === true) === isPrivate,
  );

  const written = writtenSchema.safeParse(write?.value).data;

  invariant(written !== undefined, `the request holds no written note "${title}"`);

  return written.noteID;
}

// The forget names the version that the model read, so the model reads the note first.
function buildNoteForget(noteID: string, when: ReplyCondition): ScriptedReply[] {
  return [
    { ...when, toolUse: { name: 'notebook_read', input: { noteID } } },
    {
      ...when,
      toolUse: {
        name: 'notebook_forget',
        input: (body: ScriptedBody) => ({ noteID, version: getReadVersion(body, noteID) }),
      },
    },
  ];
}

const readSchema = z.looseObject({ note: z.looseObject({ version: z.int() }) });

function getReadVersion(body: ScriptedBody, noteID: string): number {
  const read = collectToolResults(body, 'notebook_read').findLast(
    (result) => result.input['noteID'] === noteID,
  );

  const found = readSchema.safeParse(read?.value).data;

  invariant(found !== undefined, `the request holds no read of the note ${noteID}`);

  return found.note.version;
}
