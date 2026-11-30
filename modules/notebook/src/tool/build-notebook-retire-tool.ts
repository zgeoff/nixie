import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { formatUTC } from '../note/format-utc';
import { buildNoteHidden } from './build-note-hidden';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, untrusted } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const retireArguments = z.object({ note: z.string() });

const retireDescription =
  "Retires a note you are done with but want to keep. notebook.find leaves a retired note out unless you pass includeRetired, and the notebook page in the web client hides it until retired notes are shown. A retired note keeps every version and link, and you can still read, edit, link, walk and forget it. Retiring frees no room in the notebook: to free room, forget a note. Pass the note's ID as note. The result gives the note's ID, title, isRetired and retiredAt. Retiring a retired note changes nothing.";

const unretireDescription =
  "Brings a retired note back, so notebook.find lists it again without includeRetired, and so does the notebook page in the web client. Pass the note's ID as note. The result gives the note's ID, title, isRetired and retiredAt. Unretiring a note that is not retired changes nothing.";

export function buildNotebookRetireTool(
  readStore: () => NotebookToolStore,
  isRetired: boolean,
): ToolDefinition {
  return {
    name: isRetired ? 'notebook.retire' : 'notebook.unretire',
    description: isRetired ? retireDescription : unretireDescription,
    input: {
      type: 'object',
      properties: { note: noteIDInput },
      required: ['note'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        note: { type: 'string' },
        title: { type: 'string' },
        isRetired: { type: 'boolean' },
        retiredAt: { type: ['string', 'null'] },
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
        isRetired: ownerData,
        retiredAt: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',
    run: async (call) => {
      const input = retireArguments.parse(call.input);

      const set = await readStore().retire({ note: input.note, isRetired });

      if (set.status === 'refused') {
        return { status: 'ok', ...refuseNote(set.refusal) };
      }

      return {
        status: 'ok',
        result: {
          note: set.shortID,
          title: set.title,
          isRetired: set.retiredAt !== null,
          retiredAt: set.retiredAt === null ? null : formatUTC(set.retiredAt),
        },
        record: { note: set.shortID, isRetired: set.retiredAt !== null },
        ...buildNoteHidden({ [set.shortID]: set.noteID }),
      };
    },
  };
}
