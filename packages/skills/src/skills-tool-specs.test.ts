import { expect, test } from 'bun:test';
import { SKILLS_TOOL_SPECS } from './skills-tool-specs.ts';

test('it offers skills_read with a closed input', () => {
  expect(
    SKILLS_TOOL_SPECS.map((spec) => [
      spec.name,
      spec.operation,
      spec.inputSchema['additionalProperties'],
    ]),
  ).toStrictEqual([['skills_read', 'skills.read', false]]);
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
