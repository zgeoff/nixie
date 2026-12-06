import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { NotebookToolStore } from './notebook-tool-store';
import {
  linkTargetInput,
  linkTypeInput,
  noteIDInput,
  ownerData,
  refusalOutput,
} from './one-line-pattern';
import { pickLinkTarget } from './pick-link-target';
import { refuseNote } from './refuse-note';

export function buildNotebookUnlinkTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.unlink',
    description:
      'Removes the link of one type from a note to a target, and returns unlinked false when ' +
      'there was no such link. Use it when a link no longer holds, or to clear a dangling ' +
      'link that notebook.check lists. It changes no version of any note.',
    input: z.strictObject({ from: noteIDInput, to: linkTargetInput, type: linkTypeInput }),
    output: z.strictObject({ unlinked: z.boolean().exactOptional(), ...refusalOutput }),
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { unlinked: ownerData, refused: ownerData, message: ownerData },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const unlinked = await readStore().unlink({
        from: input.from,
        to: pickLinkTarget(input.to),
        type: input.type,
        logThread: context.run.logThread,
      });

      if (unlinked.status === 'refused') {
        return { status: 'ok', ...refuseNote(unlinked.refusal) };
      }

      return {
        status: 'ok',
        result: { unlinked: unlinked.isUnlinked },
        record: { from: input.from, unlinked: unlinked.isUnlinked },
      };
    },
  });
}
