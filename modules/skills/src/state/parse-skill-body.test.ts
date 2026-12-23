import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSkillBody } from './parse-skill-body.ts';

test('it reads the name and the files of a skill, and drops a field it does not know', () => {
  const body = parseSkillBody('skills.skill-written', {
    body: { name: 'garden', files: { 'SKILL.md': 'Water.', 'beds/raised.md': 'Drain.' }, hue: 1 },
    stale: true,
  });

  expect(body).toStrictEqual({
    name: 'garden',
    files: { 'SKILL.md': 'Water.', 'beds/raised.md': 'Drain.' },
  });
});

test.each([
  ['skills.skill-written', {}, 'body'],
  ['skills.skill-written', { body: { files: {} } }, 'body.name'],
  ['skills.skill-edited', { body: { name: 'garden' } }, 'body.files'],
  [
    'skills.skill-edited',
    { body: { name: 'garden', files: { 'rows.md': 4 } } },
    'body.files.rows.md',
  ],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseSkillBody(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
