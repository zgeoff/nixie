import { normalize } from 'node:path/posix';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import type { TaskSkill } from './load-or-pin-task-skills';
import { loadOrPinTaskSkills } from './load-or-pin-task-skills';
import { skillNameInput } from './skill-name-input';

const readArguments = z.object({ name: z.string(), path: z.string().optional() });

export function buildSkillReadTool(context: SkillToolsContext): ToolDefinition {
  return {
    name: 'skill.read',
    description:
      "Reads one of your skills, at the version you run with, and returns the skill's " +
      'instructions and the list of its other files, or one of those files. Use it when the ' +
      'work in front of you matches the description of a skill on your list, before you ' +
      'start, and follow what it says. A skill grants nothing, so each action it describes ' +
      'is an ordinary tool call. A skill that changed since you read it shows only after ' +
      'skill.reload.',
    input: {
      type: 'object',
      properties: {
        name: skillNameInput,
        path: {
          type: 'string',
          description:
            "A file inside the skill's folder, such as references/fields.md. Leave it out for " +
            "the skill's instructions.",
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

      return input.path === undefined
        ? buildBodyOutcome(skill)
        : buildFileOutcome(skill, input.path);
    },
  };
}

function buildBodyOutcome(skill: TaskSkill): ToolOutcome {
  const text = skill.files.get('SKILL.md') ?? '';
  const body = text.replace(/^---\n[\s\S]*?\n---(?:\n|$)/u, '');

  return {
    status: 'ok',
    result: {
      skill: skill.name,
      version: skill.skillHash,
      text: body,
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
