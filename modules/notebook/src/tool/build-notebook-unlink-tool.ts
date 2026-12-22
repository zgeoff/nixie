import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { linkSourceInput, pickLinkSource } from './link-source-input';
import type { NotebookToolStore } from './notebook-tool-store';
import { linkTargetInput, linkTypeInput, ownerData, refusalOutput } from './one-line-pattern';
import { pickLinkTarget } from './pick-link-target';
import { refuseNote } from './refuse-note';

const inputSchema = z.strictObject({
  from: linkSourceInput,
  to: linkTargetInput,
  type: linkTypeInput,
});

const outputSchema = z.strictObject({ unlinked: z.boolean().exactOptional(), ...refusalOutput });

export function buildNotebookUnlinkTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.unlink',
    description:
      'Removes the link of one type from a note to a target, and returns unlinked false when ' +
      'there was no such link. Use it when a link no longer holds, or to clear a dangling ' +
      'link that notebook.check lists. It changes no version of any note.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: [],
      results: { unlinked: ownerData, refused: ownerData, message: ownerData },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;
      const source = pickLinkSource(input.from);

      const unlinked = await readStore().unlink({
        ...source,
        to: pickLinkTarget(input.to),
        type: input.type,
      });

      if (unlinked.status === 'refused') {
        return { status: 'ok', ...refuseNote(unlinked.refusal) };
      }

      return {
        status: 'ok',
        result: { unlinked: unlinked.isUnlinked },
        record: { ...source, unlinked: unlinked.isUnlinked },
      };
    },
  });
}
