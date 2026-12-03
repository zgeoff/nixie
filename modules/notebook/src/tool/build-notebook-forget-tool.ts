import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildUnknownNote } from '../write/write-note-link';
import { buildNoteHidden } from './build-note-hidden';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, untrusted } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const forgetArguments = z.object({ id: z.string() });

const forgettingMessage =
  'The note is hidden from every tool and read now, and its erasure finishes in the background after this turn.';

export function buildNotebookForgetTool(readStore: () => NotebookToolStore): ToolDefinition {
  return {
    name: 'notebook.forget',
    description:
      'Forgets one of your notes for good, with every version and every link from it, and ' +
      'returns its ID and title. Use it for a note you no longer need, or to free room in a ' +
      'full notebook. To keep a note out of the way, use notebook.retire. The note is hidden ' +
      'at once, its erasure finishes after your turn, and it cannot be undone. A link to it ' +
      "from another note reads as gone. It needs no one's review, because the notebook is " +
      'yours.',
    input: {
      type: 'object',
      properties: {
        id: { ...noteIDInput, description: 'The ID of the note to forget, such as k3v9q2m7xa.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        note: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string', enum: ['forgetting'] },
        ...refusalOutput,
      },
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        note: ownerData,
        title: untrusted,
        status: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = forgetArguments.parse(call.input);
      const store = readStore();

      const forgotten = await store.forgetBeside(
        { note: input.id, by: 'assistant', isShortIDOnly: true },
        { thread: context.run.thread },
      );

      if (forgotten.status === 'refused') {
        return { status: 'ok', ...refuseNote(buildUnknownNote(input.id).refusal) };
      }

      return {
        status: 'ok',
        result: {
          note: forgotten.shortID,
          title: forgotten.title,
          status: 'forgetting',
          message: forgettingMessage,
        },
        record: { note: forgotten.shortID },
        ...buildNoteHidden({ [forgotten.shortID]: forgotten.noteID }),
      };
    },
  };
}
