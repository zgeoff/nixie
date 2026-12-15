import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { linkSourceInput, pickLinkSource } from './link-source-input';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import {
  linkTargetInput,
  linkTypeInput,
  oneLinePattern,
  ownerData,
  refusalOutput,
} from './one-line-pattern';
import { pickLinkTarget } from './pick-link-target';
import { refuseNote } from './refuse-note';

const oneLineRegex = new RegExp(oneLinePattern, 'u');

const inputSchema = z.strictObject({
  from: linkSourceInput,
  to: linkTargetInput,
  type: linkTypeInput,
  reason: z
    .string()
    .min(1)
    .max(200)
    .regex(oneLineRegex)
    .exactOptional()
    .describe(
      'Why the note relates, one line of up to 200 characters, such as "same landlord". ' +
        'A related link needs one. Leave it out for no reason.',
    ),
});

const outputSchema = z.strictObject({ linked: z.boolean().exactOptional(), ...refusalOutput });

export function buildNotebookLinkTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.link',
    description:
      'Links a note or checklist item to a note, memory, moment or event and returns linked. ' +
      'Use it to record what an item rests on, replaces or disputes. With notebook.read, ' +
      'memory.recall shows notes that link to a memory. An ID in the text makes no link. ' +
      'Repeating a link of the same type between the same endpoints replaces its reason.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: ['reason'],
      results: { linked: ownerData, refused: ownerData, message: ownerData },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['reason']),
    run: async (call) => {
      const input = call.input;
      const source = pickLinkSource(input.from);

      const linked = await readStore().link({
        ...source,
        to: pickLinkTarget(input.to),
        type: input.type,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
      });

      if (linked.status === 'refused') {
        return { status: 'ok', ...refuseNote(linked.refusal) };
      }

      return {
        status: 'ok',
        result: { linked: true },
        record: {
          ...source,
          from: linked.from,
          to: { [linked.target.kind]: linked.target.shownID },
          type: input.type,
        },
        ...buildNoteHidden(linked.uuids),
      };
    },
  });
}
