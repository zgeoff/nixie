import { boundedText, defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildNoteHidden } from './build-note-hidden';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import {
  linkTargetInput,
  linkTypeInput,
  noteIDInput,
  oneLinePattern,
  ownerData,
  refusalOutput,
} from './one-line-pattern';
import { pickLinkTarget } from './pick-link-target';
import { refuseNote } from './refuse-note';

const oneLineRegex = new RegExp(oneLinePattern, 'u');

export function buildNotebookLinkTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.link',
    description:
      'Links a note to another note, a memory item, a moment or an event of this ' +
      'conversation. Use it to record what a note rests on, replaces or argues with. When a ' +
      'note argues with a memory item, link it with disputes or supersedes, because ' +
      'memory.recall shows how many notes dispute or supersede each item. A note ID written in a body is only ' +
      'text, and only this tool makes a link. A note holds one link of each type to each ' +
      'target, and a second link of the same type replaces the reason.',
    input: z.strictObject({
      from: noteIDInput.describe('The ID of the note the link starts from, such as k3v9q2m7xa.'),
      to: linkTargetInput,
      type: linkTypeInput,
      reason: boundedText({ minLength: 1, maxLength: 200 })
        .regex(oneLineRegex)
        .exactOptional()
        .describe(
          'Why the note relates, one line of up to 200 characters, such as "same landlord". ' +
            'A related link needs one. Leave it out for no reason.',
        ),
    }),
    output: z.strictObject({ linked: z.boolean().exactOptional(), ...refusalOutput }),
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['reason'],
      results: { linked: ownerData, refused: ownerData, message: ownerData },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['reason']),
    run: async (call, context) => {
      const input = call.input;

      const linked = await readStore().link({
        from: input.from,
        to: pickLinkTarget(input.to),
        type: input.type,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        logThread: context.run.logThread,
      });

      if (linked.status === 'refused') {
        return { status: 'ok', ...refuseNote(linked.refusal) };
      }

      return {
        status: 'ok',
        result: { linked: true },
        record: {
          from: linked.from,
          to: { [linked.target.kind]: linked.target.shownID },
          type: input.type,
        },
        ...buildNoteHidden(linked.uuids),
      };
    },
  });
}
