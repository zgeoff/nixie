import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type NotebookScript = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'notebook' | 'retireNote' | 'forgetNote'
>;

export function buildNotebookReplies(script: NotebookScript): ScriptedReply[] {
  return [
    ...(script.notebook === undefined ? [] : buildNoteWrites(script.notebook)),
    ...(script.retireNote === undefined
      ? []
      : [{ toolUse: { name: 'notebook_retire', input: { noteID: script.retireNote } } }]),
    ...(script.forgetNote === undefined ? [] : buildNoteForget(script.forgetNote)),
  ];
}

// A note, a private note, and a link from the private note to the first. The link names each note
// by the result of the write that carried its title and its privacy, so a refused write, or a note from an earlier
// turn, never gets linked: the request fails instead.
function buildNoteWrites(notebook: NonNullable<NotebookScript['notebook']>): ScriptedReply[] {
  return [
    {
      toolUse: {
        name: 'notebook_write',
        input: { title: notebook.title, body: notebook.body, tags: ['verify'] },
      },
    },
    {
      toolUse: {
        name: 'notebook_write',
        input: { title: notebook.privateTitle, body: notebook.privateBody, isPrivate: true },
      },
    },
    {
      toolUse: {
        name: 'notebook_link',
        input: (body: ScriptedBody) => ({
          fromNoteID: getWrittenNoteID(body, notebook.privateTitle, true),
          to: getWrittenNoteID(body, notebook.title, false),
          type: 'cites',
          reason: 'the private note rests on it',
        }),
      },
    },
  ];
}

const writtenSchema = z.looseObject({ noteID: z.string() });

function getWrittenNoteID(body: ScriptedBody, title: string, isPrivate: boolean): string {
  const position = isPrivate ? -1 : -2;
  const write = collectToolResults(body, 'notebook_write').at(position);

  const written =
    write?.input['title'] === title && (write.input['isPrivate'] === true) === isPrivate
      ? writtenSchema.safeParse(write.value).data
      : undefined;

  invariant(written !== undefined, `the request holds no written note "${title}"`);

  return written.noteID;
}

// The forget names the version that the model read, so the model reads the note first.
function buildNoteForget(noteID: string): ScriptedReply[] {
  return [
    { toolUse: { name: 'notebook_read', input: { noteID } } },
    {
      toolUse: {
        name: 'notebook_forget',
        input: (body: ScriptedBody) => ({ noteID, version: getReadVersion(body, noteID) }),
      },
    },
  ];
}

const readSchema = z.looseObject({ version: z.int() });

function getReadVersion(body: ScriptedBody, noteID: string): number {
  const read = collectToolResults(body, 'notebook_read').at(-1);

  const found =
    read?.input['noteID'] === noteID ? readSchema.safeParse(read.value).data : undefined;

  invariant(found !== undefined, `the request holds no read of the note ${noteID}`);

  return found.version;
}
