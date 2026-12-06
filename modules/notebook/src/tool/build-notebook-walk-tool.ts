import { defineTool, uniqueItems, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildRefusal } from '../note/note-refusal';
import type { NotebookToolStore } from './notebook-tool-store';
import {
  linkTypeInput,
  noteIDInput,
  ownerData,
  refusalOutput,
  untrusted,
} from './one-line-pattern';
import { refuseNote } from './refuse-note';

const inputSchema = z.strictObject({
  from: noteIDInput,
  hops: wholeNumber()
    .min(1)
    .max(3)
    .exactOptional()
    .describe('How many links away to go, from 1 to 3. Leave it out for 1.'),
  types: uniqueItems(z.array(linkTypeInput))
    .exactOptional()
    .describe(
      'The link types to follow, such as ["cites", "disputes"]. Leave it out to follow every type.',
    ),
});

const outputSchema = z.strictObject({
  nodes: z.array(z.unknown()).exactOptional(),
  links: z.array(z.unknown()).exactOptional(),
  gone: z.array(z.unknown()).exactOptional(),
  isCut: z.boolean().exactOptional(),
  ...refusalOutput,
});

export function buildNotebookWalkTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.walk',
    description:
      'Walks the links from a note, 1 to 3 hops, both ways, and returns each note, item, ' +
      'moment and event it reaches, with the links between them. Use it to see what a note ' +
      'connects to before you rely on it or change it. It returns titles, states and gists, ' +
      'never the text of a note, so open a note with notebook.read. An item shows its gist ' +
      'only when you have memory.recall, and an event shows its time and role only when you ' +
      'have log.read and it is in this conversation. gone lists each target that was ' +
      'forgotten, and the walk goes no further from it. A walk stops at 200 nodes, or sooner ' +
      'at the size limit, and sets isCut.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        nodes: untrusted,
        links: untrusted,
        gone: ownerData,
        isCut: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const walked = await readStore().walk(
        {
          logThread: context.run.logThread,
          canReadLog: context.run.tools.includes('log.read'),
          canRecall: context.run.tools.includes('memory.recall'),
        },
        {
          from: input.from,
          hops: input.hops ?? 1,
          ...(input.types === undefined ? {} : { types: input.types }),
        },
      );

      if (walked.status === 'unknown') {
        return {
          status: 'ok',
          ...refuseNote(buildRefusal('UNKNOWN_NOTE', `no note has the ID ${input.from}`)),
        };
      }

      return {
        status: 'ok',
        result: walked.result,
        record: { from: input.from },
      };
    },
  });
}
