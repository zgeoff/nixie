import { expect, test } from 'bun:test';
import { collectConversionPlan } from './collect-conversion-plan.ts';

function setupTest() {
  return {
    collectPlan: (texts: Readonly<Record<string, string>>) =>
      collectConversionPlan(
        new Map(
          Object.entries(texts).map(([path, text]) => [path, new TextEncoder().encode(text)]),
        ),
      ),
  };
}

test.each([
  ['an empty mapping', 'format: 4\nprompts:\n  session: {}\n'],
  ['a mapping of no keys in block form', 'format: 4\nprompts:\n  session:\n    {}\n'],
])(
  '#collectConversionPlan skips a prompt entry that is %s, as v1 ran no override for it',
  (_case, manifest) => {
    const ctx = setupTest();

    expect(ctx.collectPlan({ 'nixie.yaml': manifest })).toStrictEqual({
      acts: [],
      unrepresentable: [],
    });
  },
);

test("#collectConversionPlan brings a skill that v1's conversation doesn't list, and switches it off", () => {
  const ctx = setupTest();

  const plan = ctx.collectPlan({
    'nixie.yaml': 'format: 4\nskills: [garden]\n',
    'skills/garden/SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n',
    'skills/orchard/SKILL.md': '---\nname: orchard\ndescription: Prunes trees.\n---\nPrune.\n',
  });

  expect(plan).toStrictEqual({
    acts: [
      {
        what: 'skill garden',
        operation: 'skills.write',
        input: {
          name: 'garden',
          files: [
            {
              path: 'SKILL.md',
              text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n',
            },
          ],
        },
      },
      {
        what: 'skill orchard',
        operation: 'skills.write',
        input: {
          name: 'orchard',
          files: [
            {
              path: 'SKILL.md',
              text: '---\nname: orchard\ndescription: Prunes trees.\n---\nPrune.\n',
            },
          ],
        },
      },
      {
        what: 'skill orchard switched off',
        operation: 'skills.switch',
        input: { name: 'orchard', isOn: false },
      },
    ],
    unrepresentable: [],
  });
});

test('#collectConversionPlan writes each part and the layout of a prompt on its own, without what is gone', () => {
  const ctx = setupTest();

  const plan = ctx.collectPlan({
    'nixie.yaml':
      'format: 4\nprompts:\n  session:\n    output: prompts/output.md\n    skillCatalog: prompts/skills.md\n    safety: prompts/lost.md\n    _template: |\n      {{ persona }}{{ parts.skillCatalog }}{{ parts.output }}\n  call:\n    safety: prompts/output.md\n',
    'prompts/output.md': 'Reply in one line.\r\n',
    'prompts/skills.md': 'Skills: {{ skillCatalog }}\n',
  });

  expect(plan).toStrictEqual({
    acts: [
      {
        what: 'prompt session output',
        operation: 'instructions.edit',
        input: { prompt: 'session', part: 'output', version: null, body: 'Reply in one line.' },
      },
      {
        what: 'prompt session layout',
        operation: 'instructions.edit',
        input: {
          prompt: 'session',
          part: '_template',
          version: null,
          body: '{{ persona }}{{ parts.output }}',
        },
      },
    ],
    unrepresentable: [
      {
        what: 'prompt session skillCatalog',
        detail:
          'the list of skills now reaches the model beside the prompt, so the import leaves it out',
      },
      {
        what: 'prompt session safety',
        detail:
          'prompts.session.safety names prompts/lost.md, which the folder holds as no text file',
      },
      {
        what: 'prompt session layout',
        detail:
          'the list of skills now reaches the model beside the prompt, so the import leaves it out',
      },
      {
        what: 'prompt call',
        detail: 'this release has no call prompt; its prompts are session, task, compaction',
      },
    ],
  });
});
