import { operation } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { buildEditedFiles } from './operations/build-edited-files.ts';
import { readEffectiveSkills } from './operations/read-effective-skills.ts';
import { writeSkillRetirement } from './operations/write-skill-retirement.ts';
import { writeSkill } from './operations/write-skill.ts';
import { skillsProjection } from './state/skills-projection.ts';
import { SKILLS_SCHEMA } from './state/skills-schema.ts';
import type {
  Skill,
  Skills,
  SkillsEditInput,
  SkillsEditOutput,
  SkillsListOutput,
  SkillsOptions,
  SkillsReadInput,
  SkillsReadOutput,
  SkillsRetireInput,
  SkillsRetireOutput,
  SkillsWriteInput,
  SkillsWriteOutput,
} from './types.ts';

// The conversation's skills: the owner's definitions folder, read at start, with the skills the
// assistant writes, edits and retires kept as sealed events. Policy decides whether a write waits
// for the owner.
export function skills(options: SkillsOptions): Skills {
  return {
    name: 'skills',
    schema: SKILLS_SCHEMA,
    projections: [skillsProjection],
    operations: {
      'skills.read': operation<SkillsReadInput, SkillsReadOutput>({
        parse: parseReadInput,
        run: (tx, input) => pickSkillRead(readEffectiveSkills(tx, options), input),
      }),
      'skills.list': operation<Readonly<Record<string, never>>, SkillsListOutput>({
        parse: parseNoInput,
        run: (tx) => ({
          skills: readEffectiveSkills(tx, options).map((skill) => toListedSkill(skill)),
        }),
      }),
      'skills.write': operation<SkillsWriteInput, SkillsWriteOutput>({
        parse: parseWriteInput,
        run: (tx, input) =>
          writeSkill(tx, options, {
            name: input.name,
            base: input.version ?? null,
            files: Object.fromEntries(input.files.map((file) => [file.path, file.text])),
          }),
      }),
      'skills.edit': operation<SkillsEditInput, SkillsEditOutput>({
        parse: parseEditInput,
        run: (tx, input) => {
          const skill = readEffectiveSkills(tx, options).find(
            (candidate) => candidate.name === input.name,
          );

          if (skill === undefined) {
            return { kind: 'not-listed', skill: input.name };
          }

          if (skill.version !== input.version) {
            return { kind: 'stale', name: skill.name, version: skill.version };
          }

          const edited = buildEditedFiles(skill, input);

          return edited.kind === 'refused'
            ? edited
            : writeSkill(tx, options, {
                name: skill.name,
                base: skill.version,
                files: edited.files,
              });
        },
      }),
      'skills.retire': operation<SkillsRetireInput, SkillsRetireOutput>({
        parse: parseRetireInput,
        run: (tx, input) => writeSkillRetirement(tx, options, input.name, input.retired),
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
      files: collectOtherFiles(skill),
    };
  }

  const text = skill.files.get(input.path);

  return text === undefined
    ? { kind: 'no-file', skill: skill.name, path: input.path }
    : { kind: 'file', skill: skill.name, version: skill.version, path: input.path, text };
}

function collectOtherFiles(skill: Skill): readonly string[] {
  return [...skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted();
}

function parseNoInput(input: unknown) {
  return isRecord(input) && Object.keys(input).length === 0
    ? ({ kind: 'valid', input: {} } as const)
    : ({ kind: 'invalid', issue: 'send an empty object' } as const);
}

function toListedSkill(skill: Skill) {
  return {
    name: skill.name,
    description: skill.description,
    version: skill.version,
    coveredTools: skill.coveredTools,
    body: skill.body,
    files: collectOtherFiles(skill),
  };
}

function parseWriteInput(input: unknown) {
  const unknown = isRecord(input)
    ? Object.keys(input).find((key) => key !== 'name' && key !== 'version' && key !== 'files')
    : undefined;

  if (!isRecord(input) || unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: 'send an object with name, files, and version to replace a skill',
    } as const;
  }

  const name = input['name'];
  const version = input['version'];
  const files = input['files'];

  if (version !== undefined && typeof version !== 'string') {
    return {
      kind: 'invalid',
      issue: 'version: give the version skills_read returned, or leave it out for a new skill',
    } as const;
  }

  if (typeof name !== 'string' || !Array.isArray(files) || files.length === 0) {
    return {
      kind: 'invalid',
      issue: 'name: write the skill name; files: give every file of the skill, SKILL.md first',
    } as const;
  }

  const entries = files.flatMap((file: unknown) =>
    isRecord(file) && typeof file['path'] === 'string' && typeof file['text'] === 'string'
      ? [{ path: file['path'], text: file['text'] }]
      : [],
  );

  return entries.length === files.length
    ? ({
        kind: 'valid',
        input: {
          name,
          ...(version === undefined ? {} : { version }),
          files: entries,
        },
      } as const)
    : ({ kind: 'invalid', issue: 'files: give each file as { path, text }' } as const);
}

const EDIT_FIELDS = new Set(['name', 'version', 'path', 'body', 'append']);

function parseEditInput(input: unknown) {
  if (!isRecord(input) || Object.keys(input).some((key) => !EDIT_FIELDS.has(key))) {
    return {
      kind: 'invalid',
      issue: 'send an object with name, version, and path, body or append',
    } as const;
  }

  const name = input['name'];
  const version = input['version'];
  const path = input['path'];
  const body = input['body'];
  const append = input['append'];

  if (
    typeof name !== 'string' ||
    typeof version !== 'string' ||
    ![path, body, append].every((value) => isOptionalText(value))
  ) {
    return {
      kind: 'invalid',
      issue: 'name and version: give the name and the version skills_read returned',
    } as const;
  }

  if ((body === undefined) === (append === undefined)) {
    return { kind: 'invalid', issue: 'give body or append, one of them' } as const;
  }

  return {
    kind: 'valid',
    input: {
      name,
      version,
      ...(typeof path === 'string' ? { path } : {}),
      ...(typeof body === 'string' ? { body } : {}),
      ...(typeof append === 'string' ? { append } : {}),
    },
  } as const;
}

function isOptionalText(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function parseRetireInput(input: unknown) {
  if (!isRecord(input) || Object.keys(input).some((key) => key !== 'name' && key !== 'retired')) {
    return { kind: 'invalid', issue: 'send an object with name, and retired to restore' } as const;
  }

  const name = input['name'];
  const retired = input['retired'] ?? true;

  return typeof name === 'string' && typeof retired === 'boolean'
    ? ({ kind: 'valid', input: { name, retired } } as const)
    : ({ kind: 'invalid', issue: 'name: write the skill name; retired: true or false' } as const);
}
