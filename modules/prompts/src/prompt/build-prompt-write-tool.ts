import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolCall, ToolDefinition, ToolOutcome, ToolRun } from '@heynixie/tools/definition';
import { z } from 'zod';
import { promptsOverrideProposedCodec } from '../override/prompts-override-proposed-codec';
import type { PromptToolsContext } from '../types';
import { buildPromptProposalHash } from './build-prompt-proposal-hash';
import { writePromptApproval } from './make-prompt-proposal-handler';
import { promptIDInput } from './prompt-id-input';
import { readPromptBaseHash } from './read-prompt-base-hash';

const filesSchema = z
  .array(
    z.strictObject({
      path: z
        .string()
        .describe(
          'persona.md for the persona. For a prompt part, the path the entry names under ' +
            'prompts/ ending in .md, .json, .yaml or .yml, such as prompts/session-conversation.md.',
        ),
      text: z.string().describe("The file's whole text."),
    }),
  )
  .describe(
    'Pass only persona.md for the persona. For a prompt, pass each part file the entry ' +
      'names or [] to override only the template. Each file can hold up to 1 MiB.',
  );

const promptWriteInput = z.strictObject({
  id: promptIDInput,
  entry: z
    .record(z.string(), z.string())
    .describe(
      'Pass {} for persona. For a prompt, give its full entry in the prompts map of nixie.yaml. ' +
        'Map each part name to its file under prompts/ and _template to the ' +
        'text of a template, such as {"conversation": "prompts/session-conversation.md"}.',
    ),
  files: filesSchema,
  reason: z
    .string()
    .describe(
      'Why the prompt should change, in a sentence for {{ owner.name }}, such as ' +
        '"Replies run long, so ask for shorter ones".',
    ),
});

export function buildPromptWriteTool(context: PromptToolsContext): ToolDefinition {
  return defineTool({
    name: 'prompt.write',
    description:
      'Proposes a change to your persona or a prompt and returns submitted with a message. ' +
      'Use it for guidance a skill or memory cannot carry. Choose persona for the shared ' +
      'persona.md file or the conversation part of session for guidance only the conversation ' +
      'needs. Read the current text with prompt.read first. ' +
      'nixie opens a pull request on the definitions repo. The change applies only ' +
      'after {{ owner.name }} merges that pull request and the new definitions go live.',
    input: promptWriteInput,
    output: z.strictObject({
      status: z.literal('submitted'),
      message: z.string(),
    }),
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['reason'],
      results: { status: 'owner_data', message: 'owner_data' },
    },
    execution: 'direct',
    run: (call, tool) => {
      const approver = tool.isApproved === true ? 'owner' : 'rule';

      return runPromptWrite(context, call, tool.run, approver);
    },
  });
}

async function runPromptWrite(
  context: PromptToolsContext,
  call: ToolCall<z.output<typeof promptWriteInput>>,
  run: ToolRun,
  approver: 'owner' | 'rule',
): Promise<ToolOutcome> {
  const input = call.input;
  const inForce = context.readInForce();

  if (inForce === null) {
    return { status: 'error', message: 'no definitions are in force yet' };
  }

  const problems = context.checkProposal({
    id: input.id,
    entry: input.entry,
    files: input.files,
  });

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
    entry: input.entry,
    files: input.files,
  });

  const proposal = {
    proposalID: createShortID(),
    promptID: input.id,
    proposalHash,
    baseHash: readPromptBaseHash(inForce, input.id),
    entry: input.entry,
    files: input.files,
    reason: input.reason,
    provenance: { runID: run.runID, callID: call.callID, profile: run.model.profile },
  };

  const recorded = approver === 'rule' ? { ...proposal, isAllowedByRule: true as const } : proposal;

  // The record keeps the reason that the pull request of the export reads. A write that the rules
  // allowed opens no proposal row, and one that you approved closes the row your answer opened.
  await withWriteTransaction(context.log.writer, async (tx) => {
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
        entry: input.entry,
        files: input.files,
        approver,
      },
    );
  });

  context.wakeExports?.();

  return {
    status: 'ok',
    result: {
      status: 'submitted',
      message:
        `nixie opens a pull request on the definitions repo with the override of ${input.id}. ` +
        'It applies after that pull request merges and the new definitions go live.',
    },
  };
}
