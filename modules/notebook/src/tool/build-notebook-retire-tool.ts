import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { formatUTC } from '../note/format-utc';
import { buildNoteHidden } from './build-note-hidden';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput, untrusted } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const retireArguments = z.object({ note: z.string() });

const retireDescription =
  'Retires a note you are done with but want to keep, so notebook.find and the notebook ' +
  "page in nixie's app leave it out unless asked for retired notes. Use it for a note that " +
  'no longer needs your attention, such as finished research. A retired note keeps every ' +
  'version and link, and you can still read, edit, link and forget it. Retiring frees no ' +
  'room in the notebook, so to free room, use notebook.forget. Retiring a retired note ' +
  'changes nothing.';

const unretireDescription =
  'Brings a retired note back, so notebook.find and the notebook page list it again. Use ' +
  'it when a retired note matters again, such as research you pick back up. Unretiring a ' +
  'note that is not retired changes nothing.';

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
