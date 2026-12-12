import type { JSONObject } from '@heynixie/log/records';
import type { ProposalFamily, SharedProposal } from '@heynixie/proposals';
import { readOpenProposals, renderSeen } from '@heynixie/proposals';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { readProposers } from './read-proposers';
import type { ProposalsToolDeps } from './types';

const families = ['action', 'skill', 'rule_change', 'mcp', 'prompt'] as const;

const proposalsSchema = z.array(
  z.looseObject({
    shortID: z.string(),
    family: z.enum([...families]),
    task: z.string().nullable().describe('the proposing task; null for yours'),
    state: z.enum(['pending', 'deferred']),
    lapsesAt: z.string(),
    seen: z
      .string()
      .describe('seen <time> once the owner had the card on screen, else not seen yet'),
    sentence: z.string().exactOptional().describe('the one line the owner reads on the card'),
  }),
);

const pendingOutput = z.strictObject({
  proposals: proposalsSchema,
});

export function buildProposalsPendingTool(deps: ProposalsToolDeps): ToolDefinition {
  return defineTool({
    name: 'proposal.list_pending',
    description:
      "Lists the proposals that still wait for {{ owner.name }}'s review, yours and those of " +
      'every task you started, each with its ID, family, the task that made it, when it ' +
      'lapses and whether {{ owner.name }} has seen it, and the line its card shows. A ' +
      'memory write that a rule holds for approval shows here as an action. Use it before you ' +
      'propose, so you never propose what already waits, and to find one to take back with ' +
      'proposal.withdraw. Only {{ owner.name }} approves or declines a proposal.',
    input: z.strictObject({
      by: z
        .enum(['me', 'tasks'])
        .exactOptional()
        .describe(
          'me for your own proposals, or tasks for those of the tasks you started. Leave it out for both.',
        ),
      family: z
        .enum([...families])
        .exactOptional()
        .describe(
          'Only proposals of one kind: action for a call that waits, skill, rule_change for ' +
            'a mandate, mcp for an outside server or tool, or prompt. Leave it out for every ' +
            'kind.',
        ),
    }),
    output: pendingOutput,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { proposals: 'untrusted' },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;
      const caller = context.run.thread;
      const db = deps.log.writer.db;

      const open = await readOpenProposals(db, deps.clock.now());
      const proposers = await readProposers(db, caller);

      const own = (row: SharedProposal) =>
        !proposers.leftProposalIDs.has(row.id) && row.thread === caller;

      const ofTasks = (row: SharedProposal) =>
        row.thread !== null && proposers.startedTaskIDs.has(row.thread);

      const listed = open.filter(
        (row) =>
          (input.family === undefined || row.family === input.family) &&
          match(input.by)
            .with('me', () => own(row))
            .with('tasks', () => ofTasks(row))
            .with(undefined, () => own(row) || ofTasks(row))
            .exhaustive(),
      );

      const names = await deps.readTaskNames();
      const sentences = await readSentences(deps, listed);

      const proposals = listed.map((row): JSONObject => {
        const task = row.thread === null || row.thread === caller ? null : row.thread;

        const shared = {
          shortID: row.shortID,
          family: row.family,
          task: task === null ? null : (names.get(task) ?? task),
          state: row.state === 'deferred' ? 'deferred' : 'pending',
          lapsesAt: new Date(row.lapsesAt).toISOString(),
          seen: renderSeen(row.firstSeenAt),
        };

        return { ...shared, sentence: sentences.get(row.id) ?? `A ${row.family} proposal` };
      });

      return {
        status: 'ok',
        result: { proposals },
        record: { proposals: listed.map((row) => ({ shortID: row.shortID })) },
      };
    },
  });
}

async function readSentences(
  deps: ProposalsToolDeps,
  rows: readonly SharedProposal[],
): Promise<ReadonlyMap<string, string>> {
  const core = deps.readCore();

  const sentences = new Map<string, string>();

  for (const family of new Set<ProposalFamily>(rows.map((row) => row.family))) {
    const handler = core.handlers.get(family);
    const own = rows.filter((row) => row.family === family);

    if (handler === undefined) {
      continue;
    }

    for (const [id, body] of await handler.readBodies(deps.log.writer.db, own)) {
      if (body !== null) {
        sentences.set(id, body.sentence);
      }
    }
  }

  return sentences;
}
