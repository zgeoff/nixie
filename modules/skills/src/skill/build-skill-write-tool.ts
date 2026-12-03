import { createShortID } from '@heynixie/db/database';
import type { ParseProblem, ParsedSkill } from '@heynixie/definitions';
import { checkSkillFiles } from '@heynixie/definitions';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { buildProposeDeps, proposeInTransaction } from '@heynixie/proposals';
import type {
  ToolCall,
  ToolContext,
  ToolDefinition,
  ToolOutcome,
} from '@heynixie/tools/definition';
import { addRelatedMemory, relatedMemoryOutput } from '@heynixie/tools/related';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { skillsWriteProposedCodec } from '../write/skills-write-proposed-codec';
import { makeSkillProposalHandler } from './make-skill-proposal-handler';
import { writeRuleAppliedSkill } from './write-rule-applied-skill';

const writeArguments = z.object({
  name: z.string(),
  files: z.object({ path: z.string(), text: z.string() }).array(),
});

export function buildSkillWriteTool(context: SkillToolsContext): ToolDefinition {
  return {
    name: 'skill.write',
    description:
      'Writes a new skill, or a new version of one, with its complete set of files, and ' +
      'returns applied or pending with a message. Use it to keep a procedure for a job that ' +
      'recurs, once you know the steps that work. Read the version in force with skill.read ' +
      "first. It waits for {{ owner.name }}'s review as a proposal, unless an allow rule " +
      'names skill.write, and then it applies at once for new tasks, so call skill.reload to ' +
      'use it here. A file holds text of up to 1 MiB, and the skill up to 10 MiB. When it ' +
      'applies, related lists memory close to the skill.',
    input: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description:
            "The skill's name, which its folder takes, in lowercase words joined by hyphens, " +
            'up to 64 characters, such as invoice-format.',
        },
        files: {
          type: 'array',
          minItems: 1,
          description:
            'Every file of the skill, because the set replaces the whole skill. SKILL.md opens ' +
            'with YAML frontmatter between --- lines that holds the name and a description, ' +
            'up to 1,024 characters, of when to use the skill.',
          items: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description:
                  "The file's path inside the skill's folder, such as SKILL.md or " +
                  'references/fields.md.',
              },
              text: { type: 'string', description: "The file's whole text." },
            },
            required: ['path', 'text'],
            additionalProperties: false,
          },
        },
      },
      required: ['name', 'files'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['applied', 'pending'] },
        proposalID: { type: 'string' },
        message: { type: 'string' },
        related: relatedMemoryOutput,
      },
      required: ['status', 'message'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        status: 'owner_data',
        proposalID: 'owner_data',
        message: 'owner_data',
        related: 'untrusted',
      },
    },
    execution: 'direct',
    run: async (call, tool) => {
      const outcome = await runSkillWrite(context, call, tool);

      if (outcome.status !== 'ok' || outcome.result['status'] !== 'applied') {
        return outcome;
      }

      const input = writeArguments.parse(call.input);

      return addRelatedMemory(outcome, context.relatedMemory, {
        callID: call.callID,
        text: [input.name, ...input.files.map((file) => file.text)].join('\n'),
      });
    },
  };
}

async function runSkillWrite(
  context: SkillToolsContext,
  call: ToolCall,
  tool: ToolContext,
): Promise<ToolOutcome> {
  const run = tool.run;
  const input = writeArguments.parse(call.input);
  const name = input.name;
  const files = input.files;
  const inForce = context.readInForce();

  if (inForce === null) {
    return { status: 'error', message: 'no definitions are in force yet' };
  }

  const checked = checkSkillFiles(name, files);

  if (isProblemList(checked)) {
    const problems = checked.map((problem) => `${problem.path}: ${problem.reason}`);

    return { status: 'error', message: `the skill fails the seed checks: ${problems.join('; ')}` };
  }

  const skill = checked;
  const base = inForce.skills.find((candidate) => candidate.name === name) ?? null;

  if (base?.skillHash === skill.skillHash) {
    return { status: 'error', message: `the files match the version of ${name} in force` };
  }

  const definitions = {
    snapshotHash: inForce.snapshotHash,
    personaVersion: inForce.personaVersion,
  };

  const provenance = { runID: run.runID, callID: call.callID, profile: run.model.profile };
  const [rule] = tool.namingRules ?? [];
  const baseHash = base?.skillHash ?? null;

  if (rule !== undefined) {
    const isApplied = await writeRuleAppliedSkill(context.log, {
      writeID: createShortID(),
      skill,
      baseHash,
      rule,
      thread: run.thread,
      definitions,
      provenance,
      at: context.clock.now(),
    });

    if (isApplied) {
      await context.runInForceSeed();

      return {
        status: 'ok',
        result: {
          status: 'applied',
          message:
            `applied ${name} under the rule ${rule.id}; it is in force for new tasks. Call ` +
            `skill.reload with ${name} to use it in this conversation.`,
        },
      };
    }
  }

  const answerContext = {
    log: context.log,
    clock: context.clock,
    definitions: () => definitions,
    runInForceSeed: context.runInForceSeed,
  };

  const deps = buildProposeDeps({
    ...answerContext,
    config: context.proposalConfig,
    handler: makeSkillProposalHandler(answerContext),
  });

  const proposed = await withWriteTransaction(context.log.writer, async (tx) => {
    const created = await proposeInTransaction(deps, tx, {
      family: 'skill',
      kind: 'internal_change',
      cause: 'skill_write',
      riskClass: 'routine',
      actionHash: skill.skillHash,
      ruleHash: null,
      thread: run.thread,
      taskID: null,
      deadlineAt: null,
      sameThing: name,
    });

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'skills.write_proposed',
        thread: run.thread,
        definitions,
        payload: skillsWriteProposedCodec.encode({
          proposalID: created.proposalID,
          name,
          skillHash: skill.skillHash,
          baseHash,
          files: [...skill.files].map(([path, text]) => ({ path, text })),
          untypedToken: null,
          provenance,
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

function isProblemList(
  checked: ParsedSkill | readonly ParseProblem[],
): checked is readonly ParseProblem[] {
  return Array.isArray(checked);
}
