import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { cutResultLists } from './cut-result-lists';
import type { NotebookToolStore } from './notebook-tool-store';
import { ownerData, untrusted } from './one-line-pattern';

const outputSchema = z.strictObject({
  orphans: z.array(z.unknown()),
  dangling: z.array(z.unknown()),
  repeatedReasons: z.array(z.unknown()),
  orphanCount: wholeNumber(),
  danglingCount: wholeNumber(),
  repeatedReasonCount: wholeNumber(),
});

export function buildNotebookCheckTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.check',
    description:
      'Checks your notebook for what to tidy, and returns 3 lists: orphans, notes that are not ' +
      'retired and have no link in or out; dangling links, whose target was forgotten; and related reasons repeated ' +
      'across more than 3 links, which a sharper link type may replace. Use it when you tidy ' +
      'the notebook. nixie never runs it for you, so set yourself a reminder to tidy when you ' +
      'want one. A note that another names only in its text is still an orphan, because only ' +
      'notebook.link makes a link. Each list holds at most 50 entries, oldest edit first, with ' +
      'its total beside it. To find old notes, use notebook.find with order oldest.',
    input: z.strictObject({}),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        orphans: untrusted,
        dangling: untrusted,
        repeatedReasons: untrusted,
        orphanCount: ownerData,
        danglingCount: ownerData,
        repeatedReasonCount: ownerData,
      },
    },
    execution: 'direct',
    run: async () => {
      const check = await readStore().readCheck();

      const result = cutResultLists(
        {
          orphans: check.orphans.map((orphan) => ({ ...orphan })),
          dangling: check.dangling.map((entry) => ({
            from: entry.from,
            to: { ...entry.to },
            type: entry.type,
          })),
          repeatedReasons: check.repeatedReasons.map((entry) => ({
            reason: entry.reason,
            count: entry.count,
            links: entry.links.map((link) => ({ from: link.from, to: { ...link.to } })),
          })),
          orphanCount: check.orphanCount,
          danglingCount: check.danglingCount,
          repeatedReasonCount: check.repeatedReasonCount,
        },
        ['orphans', 'dangling', 'repeatedReasons'],
      );

      return {
        status: 'ok',
        result,
        record: {
          orphanCount: check.orphanCount,
          danglingCount: check.danglingCount,
          repeatedReasonCount: check.repeatedReasonCount,
        },
      };
    },
  });
}
