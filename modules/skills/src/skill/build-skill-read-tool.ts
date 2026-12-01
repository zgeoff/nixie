import { normalize } from 'node:path/posix';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ShownContext } from '../shown/find-shown-context';
import { findShownContext } from '../shown/find-shown-context';
import { toSkillBody } from '../shown/to-skill-body';
import { writeShownMarks } from '../shown/write-shown-marks';
import type { SkillToolsContext } from '../types';
import type { TaskSkill } from './load-or-pin-task-skills';
import { loadOrPinTaskSkills } from './load-or-pin-task-skills';

const readArguments = z.object({ name: z.string(), path: z.string().optional() });

export function buildSkillReadTool(context: SkillToolsContext): ToolDefinition {
  return {
    name: 'skill_read',
    description:
      'Reads one of your skills at the version this task runs with. Without a path it returns the ' +
      "skill's instructions and the list of its other files; with a path it returns that file. " +
      'Follow a skill only when the task matches its description. A skill grants nothing: each ' +
      'action it describes is an ordinary tool call.',
    input: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'the skill to read, as the catalog names it' },
        path: {
          type: 'string',
          description:
            "a file inside the skill's folder, such as references/fields.md; leave it out for the SKILL.md body",
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        version: { type: 'string', description: 'the content hash of the skill version you read' },
        text: { type: 'string', description: 'the SKILL.md body, or the file at the path' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: "the skill's other files, which a path reads",
        },
      },
      required: ['skill', 'version', 'text', 'files'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],

      // A vendored skill fills its folder with someone else's text, so the text and the file paths
      // are untrusted. The name and the version come from the owner's catalog.
      results: {
        skill: 'owner_data',
        version: 'owner_data',
        text: 'untrusted',
        files: 'untrusted',
      },
    },
    execution: 'direct',
    run: async (call, tool) => {
      const input = readArguments.parse(call.input);
      const name = input.name;
      const inForce = context.readInForce();

      const skills = await loadOrPinTaskSkills(context.log, {
        thread: tool.run.thread,
        inForce,
        list: context.readSkillList(tool.run, inForce),
        isRestricted: tool.run.skills !== undefined,
      });

      const skill = skills.find((candidate) => candidate.name === name);

      if (skill === undefined) {
        return { status: 'error', message: `the skill ${name} is not on your skill list` };
      }

      if (input.path === undefined) {
        return buildMarkedOutcome(buildBodyOutcome(skill), skill, findShownContext(tool.run));
      }

      const outcome = buildFileOutcome(skill, input.path);

      return normalize(input.path) === 'SKILL.md'
        ? buildMarkedOutcome(outcome, skill, findShownContext(tool.run))
        : outcome;
    },
  };
}

// The model read the instructions, so a later call of one of the skill's tools in the same context
// runs at once. The mark commits with the result, so a result the output check refuses marks none.
function buildMarkedOutcome(
  outcome: ToolOutcome,
  skill: TaskSkill,
  context: ShownContext | null,
): ToolOutcome {
  if (outcome.status === 'error' || context === null || skill.frontmatter.tools.length === 0) {
    return outcome;
  }

  return {
    ...outcome,
    writeBeside: (tx, resultSequence) =>
      writeShownMarks(tx, context, { skillHashes: [skill.skillHash], resultSequence }),
  };
}

function buildBodyOutcome(skill: TaskSkill): ToolOutcome {
  return {
    status: 'ok',
    result: {
      skill: skill.name,
      version: skill.skillHash,
      text: toSkillBody(skill.files),
      files: [...skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
    },
  };
}

function buildFileOutcome(skill: TaskSkill, path: string): ToolOutcome {
  const normalized = normalize(path);

  if (path.startsWith('/') || normalized === '..' || normalized.startsWith('../')) {
    return { status: 'error', message: `the path ${path} is outside the skill's folder` };
  }

  const text = skill.files.get(normalized);

  if (text === undefined) {
    return { status: 'error', message: `the skill ${skill.name} has no file at ${path}` };
  }

  return {
    status: 'ok',
    result: { skill: skill.name, version: skill.skillHash, text, files: [] },
  };
}
