import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { buildProposeDeps, proposeInTransaction } from '@heynixie/proposals';
import type { ToolCall, ToolDefinition, ToolOutcome, ToolRun } from '@heynixie/tools/definition';
import { z } from 'zod';
import { promptsOverrideProposedCodec } from '../override/prompts-override-proposed-codec';
import type { PromptToolsContext } from '../types';
import { buildPromptOverrideHash } from './build-prompt-override-hash';
import { buildPromptProposalHash } from './build-prompt-proposal-hash';
import { makePromptProposalHandler } from './make-prompt-proposal-handler';
import { promptIDInput } from './prompt-id-input';
import { promptIDs } from './prompt-ids';
import { promptPartFileSchema } from './prompt-proposal-schema';

export function buildPromptWriteTool(context: PromptToolsContext): ToolDefinition {
  return {
    name: 'prompt.write',
    description:
      "Proposes an override of one of nixie's built-in prompts, and returns the proposal's " +
      'ID. Use it when {{ owner.name }} wants nixie told to behave differently in a way a ' +
      'skill or memory cannot carry. Read the prompt with prompt.read first. ' +
      '{{ owner.nameAtSentenceStart }} approves, edits or rejects it, and an approval opens ' +
      'a pull request on the definitions repo. The override applies only after that pull ' +
      'request merges and the new definitions go live.',
    input: {
      type: 'object',
      properties: {
        id: promptIDInput,
        entry: {
          type: 'object',
          description:
            "The prompt's entry in the prompts: map of nixie.yaml: each part to override, by " +
            'name, mapped to the path of its file under prompts/, and _template mapped to the ' +
            'text of a template, such as {"tone": "prompts/session-tone.md"}.',
          additionalProperties: { type: 'string' },
        },
        files: {
          type: 'array',
          description:
            'Each part file the entry names, at most 1 MiB each. Pass [] when the entry ' +
            'overrides only the template.',
          items: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description:
                  'The path the entry names, under prompts/ and ending in .md, .json, .yaml ' +
                  'or .yml, such as prompts/session-tone.md.',
              },
              text: { type: 'string', description: "The file's whole text." },
            },
            required: ['path', 'text'],
            additionalProperties: false,
          },
        },
        reason: {
          type: 'string',
          description:
            'Why the prompt should change, in a sentence for {{ owner.name }}, such as "Replies ' +
            'run long, so ask for shorter ones".',
        },
      },
      required: ['id', 'entry', 'files', 'reason'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending'] },
        proposalID: { type: 'string' },
        message: { type: 'string' },
      },
      required: ['status', 'proposalID', 'message'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['reason'],
      results: { status: 'owner_data', proposalID: 'owner_data', message: 'owner_data' },
    },
    execution: 'direct',
    run: (call, tool) => runPromptWrite(context, call, tool.run),
  };
}

const writeArguments = z.object({
  id: z.enum(promptIDs),
  entry: z.record(z.string(), z.string()),
  files: promptPartFileSchema.array(),
  reason: z.string(),
});

async function runPromptWrite(
  context: PromptToolsContext,
  call: ToolCall,
  run: ToolRun,
): Promise<ToolOutcome> {
  const input = writeArguments.parse(call.input);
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
    return { status: 'error', message: 'a proposal needs a reason, in a sentence' };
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

  const answerContext = {
    log: context.log,
    clock: context.clock,
    definitions: () => definitions,
    readInForce: context.readInForce,
    checkProposal: context.checkProposal,
  };

  const deps = buildProposeDeps({
    ...answerContext,
    config: context.proposalConfig,
    handler: makePromptProposalHandler(answerContext),
  });

  const proposed = await withWriteTransaction(context.log.writer, async (tx) => {
    const created = await proposeInTransaction(deps, tx, {
      family: 'prompt',
      kind: 'internal_change',
      cause: 'prompt_override',
      riskClass: 'always_ask',
      actionHash: proposalHash,
      ruleHash: null,
      thread: run.thread,
      taskID: null,
      deadlineAt: null,
      sameThing: input.id,
    });

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'prompts.override_proposed',
        thread: run.thread,
        definitions,
        payload: promptsOverrideProposedCodec.encode({
          proposalID: created.proposalID,
          promptID: input.id,
          proposalHash,
          baseHash: buildPromptOverrideHash(inForce.prompts[input.id]),
          entry: input.entry,
          files: input.files,
          reason: input.reason,
          provenance: { runID: run.runID, callID: call.callID, profile: run.model.profile },
        }),
      },
    ]);

    return created;
  });

  const replacedNote = proposed.replaced === null ? '' : `; it replaced ${proposed.replaced}`;

  return {
    status: 'ok',
    result: {
      status: 'pending',
      proposalID: proposed.shortID,
      message: `pending approval as ${proposed.shortID}${replacedNote}`,
    },
  };
}
