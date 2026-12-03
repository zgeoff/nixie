import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildRefusal } from '../note/note-refusal';
import { linkTypes } from '../types';
import type { NotebookToolStore } from './notebook-tool-store';
import {
  linkTypeInput,
  noteIDInput,
  ownerData,
  refusalOutput,
  untrusted,
} from './one-line-pattern';
import { refuseNote } from './refuse-note';

const walkArguments = z.object({
  from: z.string(),
  hops: z.int().optional(),
  types: z.array(z.enum(linkTypes)).optional(),
});

export function buildNotebookWalkTool(readStore: () => NotebookToolStore): ToolDefinition {
  return {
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
    input: {
      type: 'object',
      properties: {
        from: noteIDInput,
        hops: {
          type: 'integer',
          minimum: 1,
          maximum: 3,
          description: 'How many links away to go, from 1 to 3. Leave it out for 1.',
        },
        types: {
          type: 'array',
          items: linkTypeInput,
          uniqueItems: true,
          description:
            'The link types to follow, such as ["cites", "disputes"]. Leave it out to follow ' +
            'every type.',
        },
      },
      required: ['from'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        nodes: { type: 'array' },
        links: { type: 'array' },
        gone: { type: 'array' },
        isCut: { type: 'boolean' },
        ...refusalOutput,
      },
      additionalProperties: false,
    },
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
      const input = walkArguments.parse(call.input);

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
  };
}
