import { operation } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { Skill, Skills, SkillsOptions, SkillsReadInput, SkillsReadOutput } from './types.ts';

// The conversation's skills, which the model reads with skills.read. The skills come from the
// owner's definitions folder at start, so the feature keeps no state of its own.
export function skills(options: SkillsOptions): Skills {
  return {
    name: 'skills',
    operations: {
      'skills.read': operation<SkillsReadInput, SkillsReadOutput>({
        parse: parseReadInput,
        run: (_tx, input) => pickSkillRead(options.skills, input),
      }),
    },
  };
}

function parseReadInput(input: unknown) {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with the name of a skill' } as const;
  }

  const name = input['name'];
  const path = input['path'];
  const unknown = Object.keys(input).find((key) => key !== 'name' && key !== 'path');

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; skills.read takes name and path`,
    } as const;
  }

  if (typeof name !== 'string' || name.length === 0) {
    return { kind: 'invalid', issue: 'name: write the name of a skill on your list' } as const;
  }

  if (path === undefined) {
    return { kind: 'valid', input: { name } } as const;
  }

  return typeof path === 'string' && isInsideFolder(path)
    ? ({ kind: 'valid', input: { name, path } } as const)
    : ({
        kind: 'invalid',
        issue: "path: write a path inside the skill's folder, such as references/fields.md",
      } as const);
}

function isInsideFolder(path: string): boolean {
  const parts = path.split('/');

  return (
    !path.includes('\\') && parts.every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

function pickSkillRead(listed: readonly Skill[], input: SkillsReadInput): SkillsReadOutput {
  const skill = listed.find((candidate) => candidate.name === input.name);

  if (skill === undefined) {
    return { kind: 'not-listed', skill: input.name };
  }

  if (input.path === undefined) {
    return {
      kind: 'skill',
      skill: skill.name,
      version: skill.version,
      text: skill.body,
      files: [...skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
    };
  }

  const text = skill.files.get(input.path);

  return text === undefined
    ? { kind: 'no-file', skill: skill.name, path: input.path }
    : { kind: 'file', skill: skill.name, version: skill.version, path: input.path, text };
}
