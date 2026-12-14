import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { bodyChangesSchema, defineTool } from '@heynixie/tools/definition';
import type { ToolCall, ToolDefinition, ToolOutcome, ToolRun } from '@heynixie/tools/definition';
import { z } from 'zod';
import { promptsOverrideProposedCodec } from '../override/prompts-override-proposed-codec';
import type { PromptToolsContext, PromptsTables } from '../types';
import { buildPromptEdit } from './build-prompt-edit';
import { buildPromptProposalHash } from './build-prompt-proposal-hash';
import { writePromptApproval } from './make-prompt-proposal-handler';
import { promptIDInput } from './prompt-id-input';
import { readPromptBaseHash } from './read-prompt-base-hash';
import { readPromptEditBase } from './read-prompt-edit-base';

const promptEditInput = z.strictObject({
  id: promptIDInput,
  version: z
    .string()
    .min(1)
    .describe('Use pending.version from prompt.read when present. Otherwise use the live version.'),
  part: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'A part name from prompt.read, such as instruction, or _template for the layout. Leave out for persona.',
    ),
  body: z
    .string()
    .exactOptional()
    .describe(
      'The whole replacement text, such as "Keep the dates." Leave out for changes, append or reset.',
    ),
  changes: bodyChangesSchema,
  append: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Text to add after the changes, such as " Keep the dates." Leave out to add nothing.',
    ),
  reset: z
    .boolean()
    .exactOptional()
    .describe(
      'Pass true alone to restore the built-in part or template. Leave out to edit the text.',
    ),
  reason: z
    .string()
    .describe(
      'Why the prompt should change, in a sentence for {{ owner.name }}, such as ' +
        '"Replies run long, so ask for shorter ones".',
    ),
});

export function buildPromptEditTool(context: PromptToolsContext): ToolDefinition {
  return defineTool({
    name: 'prompt.edit',
    description:
      'Proposes an edit to one prompt part, its template or your persona and returns submitted with a message. ' +
      'Use it for guidance a skill or memory cannot carry. For conversation alone, edit the conversation part of session. ' +
      'Read the text and version with prompt.read first. Give body alone, changes and optional append, append alone or reset alone. ' +
      'Each file can hold up to 1 MiB. If the version changed, read it again. ' +
      'nixie opens or updates the prompt’s pull request on the definitions repo. The change applies only ' +
      'after {{ owner.name }} merges that pull request and the new definitions go live.',
    input: promptEditInput,
    output: z.strictObject({
      status: z.literal('submitted'),
      message: z.string(),
    }),
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['body', 'changes', 'append', 'reason'],
      results: { status: 'owner_data', message: 'owner_data' },
    },
    execution: 'direct',
    run: (call, tool) => {
      const approver = tool.isApproved === true ? 'owner' : 'rule';

      return runPromptEdit(context, call, tool.run, approver);
    },
  });
}

async function runPromptEdit(
  context: PromptToolsContext,
  call: ToolCall<z.output<typeof promptEditInput>>,
  run: ToolRun,
  approver: 'owner' | 'rule',
): Promise<ToolOutcome> {
  const input = call.input;
  const inForce = context.readInForce();

  if (inForce === null) {
    return { status: 'error', message: 'no definitions are in force yet' };
  }

  const base = await readPromptEditBase(context, input.id, inForce);

  if (base.pending?.status === 'unavailable') {
    return {
      status: 'error',
      message: 'Could not check for pending edits. Try prompt.read again before editing.',
    };
  }

  const live = input.id === 'persona' ? undefined : inForce.prompts[input.id];
  const override = base.source ? base.source.override : live;

  if (input.version !== (base.pending?.version ?? base.version)) {
    return {
      status: 'error',
      message:
        'The text changed since you read it. Read it again with prompt.read and use pending.version when present.',
    };
  }

  const draft = buildPromptEdit(input, override, base.source?.persona ?? inForce.persona);

  if ('status' in draft) {
    return draft;
  }

  const problems = context.checkProposal(draft);

  if (problems.length > 0) {
    const reasons = problems.map((problem) => `${problem.path}: ${problem.reason}`);

    return {
      status: 'error',
      message: `the override fails the definitions checks: ${reasons.join('; ')}`,
    };
  }

  if (input.reason.trim().length === 0) {
    return { status: 'error', message: 'an override needs a reason, in a sentence' };
  }

  const definitions = {
    snapshotHash: inForce.snapshotHash,
    personaVersion: inForce.personaVersion,
  };

  const proposalHash = buildPromptProposalHash({
    promptID: input.id,
    entry: draft.entry,
    files: draft.files,
  });

  const proposal = {
    proposalID: createShortID(),
    promptID: input.id,
    proposalHash,
    ...(base.source
      ? {
          source: {
            hash: base.source.hash,
            revision: base.source.pullRequest?.revision ?? null,
            number: base.source.pullRequest?.number ?? null,
          },
        }
      : {}),
    baseHash: readPromptBaseHash(inForce, input.id),
    entry: draft.entry,
    files: draft.files,
    reason: input.reason,
    provenance: { runID: run.runID, callID: call.callID, profile: run.model.profile },
  };

  const recorded = approver === 'rule' ? { ...proposal, isAllowedByRule: true as const } : proposal;

  // The record keeps the reason that the pull request of the export reads. A write that the rules
  // allowed opens no proposal row, and one that you approved closes the row your answer opened.
  const saved = await withWriteTransaction(context.log.writer, async (tx) => {
    if (base.source) {
      const current = await tx
        .$extendTables<PromptsTables>()
        .selectFrom('prompt_approvals')
        .select('approval_id')
        .where('prompt_id', '=', input.id)
        .where('state', '=', 'current')
        .executeTakeFirst();

      if (
        (current?.approval_id ?? null) !== base.source.approvalID ||
        readPromptBaseHash(context.readInForce(), input.id) !== proposal.baseHash
      ) {
        return false;
      }
    }

    await run.requireUncut?.(tx);

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'prompts.override_proposed',
        thread: run.thread,
        definitions,
        payload: promptsOverrideProposedCodec.encode(recorded),
      },
    ]);

    await writePromptApproval(
      tx,
      {
        log: context.log,
        clock: context.clock,
        definitions: () => definitions,
        readInForce: context.readInForce,
        checkProposal: context.checkProposal,
      },
      {
        state: {
          proposal,
          thread: run.thread,
          proposedAt: context.clock.now(),
          outcome: null,
        },
        entry: draft.entry,
        files: draft.files,
        approver,
      },
    );

    return true;
  });

  if (!saved) {
    return {
      status: 'error',
      message: 'Another edit arrived. Read the latest version with prompt.read.',
    };
  }

  context.wakeExports?.();

  return {
    status: 'ok',
    result: {
      status: 'submitted',
      message: `${base.source?.pullRequest ? `nixie updates ${base.source.pullRequest.url} with the edit to ${input.id}. ` : `nixie opens a pull request on the definitions repo with the override of ${input.id}. `}It applies after that pull request merges and the new definitions go live.`,
    },
  };
}
