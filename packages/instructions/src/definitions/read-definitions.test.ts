import { expect, test } from 'bun:test';
import { readDefinitions } from './read-definitions.ts';

function setupTest() {
  const readPaths: string[] = [];

  return {
    readPaths,
    read: (files: Readonly<Record<string, string>>) =>
      readDefinitions((path) => {
        readPaths.push(path);

        const text = Object.hasOwn(files, path) ? files[path] : undefined;

        return Promise.resolve(text);
      }),
  };
}

test('it gives no persona, no overrides and no warning for an empty folder', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({});

  expect(definitions).toStrictEqual({
    kind: 'parsed',
    definitions: { persona: '', prompts: {}, warnings: [] },
  });
});

test('it reads the persona without its byte order mark, with LF line endings and no trailing break', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({
    'persona.md': `${String.fromCodePoint(0xfe_ff)}You are Pip.\r\nBe kind.\r\n`,
  });

  expect(definitions).toStrictEqual({
    kind: 'parsed',
    definitions: { persona: 'You are Pip.\nBe kind.', prompts: {}, warnings: [] },
  });
});

test('it reads each override part from the file nixie.yaml names, and the template from nixie.yaml', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({
    'nixie.yaml':
      'format: 7\nprompts:\n  session:\n    output: prompts/output.md\n    _template: |\n      {{ parts.output }}\n',
    'prompts/output.md': 'Write to {{ owner.name }} briefly.\n\n',
  });

  expect(definitions).toStrictEqual({
    kind: 'parsed',
    definitions: {
      persona: '',
      prompts: {
        session: {
          parts: { output: 'Write to {{ owner.name }} briefly.' },
          template: '{{ parts.output }}',
        },
      },
      warnings: [],
    },
  });
});

test('it reads no overrides from a manifest older than format 3', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({
    'nixie.yaml': 'format: 2\nprompts:\n  session:\n    output: missing.md\n',
  });

  expect(definitions).toStrictEqual({
    kind: 'parsed',
    definitions: {
      persona: '',
      prompts: {},
      warnings: [
        { path: 'nixie.yaml', reason: "prompts is set, and this release doesn't apply it" },
      ],
    },
  });
});

test('it warns once for each manifest field and the compaction override that this release reads past', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({
    'nixie.yaml':
      'format: 7\nskills: [cooking]\nrules: []\nprompts:\n  compaction:\n    instruction: prompts/summary.md\n',
  });

  expect(definitions).toStrictEqual({
    kind: 'parsed',
    definitions: {
      persona: '',
      prompts: {},
      warnings: [
        { path: 'nixie.yaml', reason: "rules is set, and this release doesn't apply it" },
        { path: 'nixie.yaml', reason: "skills is set, and this release doesn't apply it" },
        {
          path: 'nixie.yaml',
          reason: "prompts.compaction is set, and this release doesn't apply a compaction override",
        },
      ],
    },
  });
});

test.each([
  ['format: [1]\n', 'format must be a whole number'],
  ['format: 9\n', 'format 9 is not one this release reads, which is 2, 3, 4, 5, 6, 7'],
  ['- a list\n', 'the manifest must be a YAML mapping'],
  ['format: 7\nprompts: [session]\n', 'prompts must be a mapping'],
  [
    'format: 7\nprompts:\n  voice: {}\n',
    'prompts.voice: there is no such prompt; the prompts are session, task',
  ],
  ['format: 7\nprompts:\n  session:\n    output: 3\n', 'prompts.session.output must be a string'],
  [
    'format: 7\nprompts:\n  session:\n    output: prompts/gone.md\n',
    'prompts.session.output: the definitions hold no file prompts/gone.md',
  ],
  [
    'format: 7\nprompts:\n  session:\n    output: ../secret.md\n',
    'prompts.session.output: name a file inside the definitions folder, such as prompts/output.md',
  ],
  [
    'format: 7\nprompts:\n  session:\n    output: /etc/hosts\n',
    'prompts.session.output: name a file inside the definitions folder, such as prompts/output.md',
  ],
  [
    'format: 7\nprompts:\n  session:\n    tone: prompts/tone.md\n',
    'prompts.session.tone: the session prompt has no such part; its parts are persona, conversation, placementMemory, placementReminder, placementSkill, placementNote, placementTask, placement, output, safety',
  ],
  [
    'format: 7\nprompts:\n  session:\n    skillCatalog: prompts/catalog.md\n',
    'prompts.session.skillCatalog: the skill list now reaches the model beside the conversation, so remove it',
  ],
])('it refuses the manifest %j and says why', async (manifest, reason) => {
  const ctx = setupTest();

  const definitions = await ctx.read({ 'nixie.yaml': manifest });

  expect(definitions).toStrictEqual({
    kind: 'refused',
    problems: [{ path: 'nixie.yaml', reason }],
  });
});

test('it refuses a manifest that is not YAML', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({ 'nixie.yaml': 'format: [7\n' });

  expect(definitions).toMatchObject({
    kind: 'refused',
    problems: [{ path: 'nixie.yaml' }],
  });
});

test('it refuses an override part that reads a path the prompt lacks, at the part file', async () => {
  const ctx = setupTest();

  const definitions = await ctx.read({
    'nixie.yaml': 'format: 7\nprompts:\n  task:\n    frame: prompts/frame.md\n',
    'prompts/frame.md': 'You are {{ task.title }}.',
  });

  expect(definitions).toStrictEqual({
    kind: 'refused',
    problems: [
      {
        path: 'prompts/frame.md',
        reason:
          'the frame part of the task prompt reads {{ task.title }}, which it does not accept; it accepts persona, owner.name, task.name, task.brief, task.reportTargetSentence, parts.persona',
      },
    ],
  });
});

test('it never reads a part file that the manifest names outside the folder', async () => {
  const ctx = setupTest();

  await ctx.read({
    'nixie.yaml':
      'format: 7\nprompts:\n  session:\n    output: ../secret.md\n    safety: /etc/hosts\n',
  });

  expect(ctx.readPaths).toStrictEqual(['persona.md', 'nixie.yaml']);
});

test('it reads no part file named under the compaction prompt, an unknown prompt or a part that does not exist', async () => {
  const ctx = setupTest();

  await ctx.read({
    'nixie.yaml':
      'format: 7\nprompts:\n  compaction:\n    instruction: prompts/summary.md\n  voice:\n    tone: prompts/voice.md\n  session:\n    skillCatalog: prompts/catalog.md\n    output: prompts/output.md\n',
    'prompts/output.md': 'Be brief.',
  });

  expect(ctx.readPaths).toStrictEqual(['persona.md', 'nixie.yaml', 'prompts/output.md']);
});
