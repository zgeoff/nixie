import { expect, test } from 'bun:test';
import { SKILLS_TOOL_SPECS } from './skills-tool-specs.ts';

test('it offers the four skill tools, each with a closed input', () => {
  expect(
    SKILLS_TOOL_SPECS.map((spec) => [
      spec.name,
      spec.operation,
      spec.inputSchema['additionalProperties'],
    ]),
  ).toStrictEqual([
    ['skills_read', 'skills.read', false],
    ['skills_write', 'skills.write', false],
    ['skills_edit', 'skills.edit', false],
    ['skills_retire', 'skills.retire', false],
  ]);
});

test('it names the skill as the source only of a result that gives the model its instructions', () => {
  const read = SKILLS_TOOL_SPECS.find((spec) => spec.name === 'skills_read');

  expect([
    read?.sources?.({ kind: 'skill', skill: 'garden', version: 'v', text: 'Water.', files: [] }),
    read?.sources?.({
      kind: 'file',
      skill: 'garden',
      version: 'v',
      path: 'rows.md',
      text: 'Rows.',
    }),
    read?.sources?.({ kind: 'not-listed', skill: 'garden' }),
  ]).toStrictEqual([[{ type: 'skill', id: 'garden' }], [], []]);
});

test('it names no source for a write, edit or retire result, which holds no skill text', () => {
  const changes = SKILLS_TOOL_SPECS.filter((spec) => spec.name !== 'skills_read');

  expect(
    changes.map((spec) => [
      spec.name,
      spec.sources?.({ kind: 'applied', name: 'garden', version: 'v' }),
    ]),
  ).toStrictEqual([
    ['skills_write', []],
    ['skills_edit', []],
    ['skills_retire', []],
  ]);
});
