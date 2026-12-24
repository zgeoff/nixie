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

test('#collectConversionPlan names the v1 tasks that use a skill it leaves out of the conversation', () => {
  const ctx = setupTest();

  const plan = ctx.collectPlan({
    'nixie.yaml': 'format: 4\nskills: [garden]\n',
    'skills/garden/SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n',
    'skills/orchard/SKILL.md': '---\nname: orchard\ndescription: Prunes trees.\n---\nPrune.\n',
    'skills/hedge/SKILL.md': '---\nname: hedge\ndescription: Trims hedges.\n---\nTrim.\n',
    'tasks/winter-prune/task.yaml': 'skills: [orchard]\n',
    'tasks/spring-prune/task.yaml': 'skills:\n  - orchard\n  - garden\n',
  });

  expect(plan.unrepresentable).toStrictEqual([
    {
      what: 'skill hedge',
      detail:
        "v1 kept it out of the conversation's skills in nixie.yaml, and this release gives the assistant every skill of yours, so the import leaves it out",
    },
    {
      what: 'skill orchard',
      detail:
        "v1 kept it out of the conversation's skills in nixie.yaml but the v1 tasks spring-prune, winter-prune name it, and this release gives the assistant every skill of yours, so the import leaves it out and those tasks lose it",
    },
  ]);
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
