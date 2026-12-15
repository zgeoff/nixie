import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { cutResultLists } from './cut-result-lists';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, untrusted } from './one-line-pattern';

const inputSchema = z.strictObject({});

const outputSchema = z.strictObject({
  dangling: z.array(z.unknown()),
  danglingCount: wholeNumber(),
});

export function buildNotebookCheckTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.check',
    description:
      'Lists broken links, including links to forgotten items and erased events, and returns ' +
      'their total count. You see up to 50, oldest edit first. Use notebook.unlink to remove ' +
      'broken links, then check again for more.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        dangling: untrusted,
        danglingCount: ownerData,
      },
    },
    execution: 'direct',
    run: async () => {
      const check = await readStore().readCheck();

      const result = cutResultLists(
        {
          dangling: check.dangling.map((entry) => ({
            from:
              entry.item === undefined ? entry.from : { checklist: entry.from, item: entry.item },
            to: { ...entry.to },
            type: entry.type,
          })),
          danglingCount: check.danglingCount,
        },
        ['dangling'],
      );

      return {
        status: 'ok',
        result,
        record: {
          danglingCount: check.danglingCount,
        },
      };
    },
  });
}
