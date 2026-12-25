import { expect, test } from 'bun:test';
import type { Actor, PolicyInput, Ruling } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { skills } from './skills.ts';
import { startSkillsHost } from './test-utils/start-skills-host.ts';

async function setupTest() {
  const options = {
    isOwner: (actor: Pick<Actor, 'id'>) => actor.id === 'owner',
    readListed: () => Promise.resolve('all' as const),
    renderOutsideText: (text: string) => `<outside>\n${text}\n</outside>`,
  };

  const skilling = skills(options);

  // What the policy was asked about each skill write the assistant made.
  const assistantWrites: PolicyInput[] = [];

  const testHost = await startTestHost({
    features: [skilling.feature],
    services: [buildSubjectsService('threads', ['thread'])],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],

    // The owner approves each skill the assistant writes under a name that starts with held-, and
    // the approval runs it.
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      const name = isRecord(input.input) ? input.input['name'] : null;
      const isHeld = typeof name === 'string' && name.startsWith('held-');

      if (input.actor.id === 'assistant' && input.operation === 'skills.write') {
        assistantWrites.push(input);
      }

      const ruling: Ruling =
        input.actor.id === 'assistant' &&
        input.operation === 'skills.write' &&
        input.check.kind === 'new' &&
        isHeld
          ? {
              kind: 'ask',
              reason: { text: 'the owner approves each skill you write', credits: [] },
            }
          : { kind: 'allow', reason: { text: 'allowed', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  return {
    skilling,
    testHost,
    assistantWrites,
    owner: testHost.capability(),
    assistant: testHost.host.capability(
      { id: 'assistant', label: 'Assistant' },
      ['skills.read', 'skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
      { cause: [{ type: 'threads.thread', id: 'conversation' }] },
    ),

    // The assistant at work in one conversation.
    assistantIn: (threadID: string) =>
      testHost.host.capability({ id: 'assistant', label: 'Assistant' }, ['skills.write'], {
        cause: [{ type: 'threads.thread', id: threadID }],
      }),
    approveOpenQuestion: async () => {
      const read = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(read.kind === 'done', 'the questions were not read');

      const [question] = read.value;

      invariant(question?.description.kind === 'drawn', 'the held write has a question');

      await testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    readQuestionStates: async () => {
      const read = await testHost.capability().act('kernel.questions', {});

      invariant(read.kind === 'done', 'the questions were not read');

      return read.value.map((question) => question.state.kind);
    },
    restart: async () => {
      const fresh = skills(options);

      return { skilling: fresh, testHost: await testHost.restart([fresh.feature]) };
    },
  };
}

test("it gives the assistant the owner's skill with its version, its other files and the skill as the source", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const read = await ctx.assistant.act('skills.read', { name: 'garden' });

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'skill',
      skill: 'garden',
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      text: 'Water.\n',
      files: ['beds/raised.md'],
    },
    sources: [{ type: 'skills.skill', id: expect.any(String) }],
  });
});

test('it names the skill as the source of a read of one of its files, so a forget of the skill reaches the text', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const read = await ctx.assistant.act('skills.read', { name: 'garden', path: 'beds/raised.md' });

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'file',
      skill: 'garden',
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      path: 'beds/raised.md',
      text: 'Raised beds drain.',
    },
    sources: [{ type: 'skills.skill', id: expect.any(String) }],
  });
});

test.each([
  ['a file the skill lacks', { name: 'garden', path: 'beds/sunken.md' }, 'no-file'],
  ['a skill not on the list', { name: 'orchard' }, 'not-listed'],
])(
  'it names no source for a read of %s, which gives no text of a skill',
  async (_case, input, kind) => {
    const ctx = await setupTest();

    await ctx.owner.act('skills.write', {
      name: 'garden',
      files: [
        { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
        { path: 'beds/raised.md', text: 'Raised beds drain.' },
      ],
    });

    const read = await ctx.assistant.act('skills.read', input);

    expect(read).toMatchObject({ kind: 'done', value: { kind }, sources: [] });
  },
);

test.each([['./beds/raised.md'], ['beds//raised.md'], ['beds/../beds/raised.md']])(
  'it reads the file that the path %s names, and answers its plain path',
  async (path) => {
    const ctx = await setupTest();

    await ctx.owner.act('skills.write', {
      name: 'garden',
      files: [
        { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
        { path: 'beds/raised.md', text: 'Raised beds drain.' },
      ],
    });

    const read = await ctx.assistant.act('skills.read', { name: 'garden', path });

    expect(read).toMatchObject({
      kind: 'done',
      value: { kind: 'file', path: 'beds/raised.md', text: 'Raised beds drain.' },
    });
  },
);

test.each([['../persona.md'], ['beds/../../persona.md'], ['/etc/hosts'], ['./']])(
  'it refuses a read of the path %s outside the skill folder',
  async (path) => {
    const ctx = await setupTest();
    const read = await ctx.assistant.act('skills.read', { name: 'garden', path });

    expect(read).toStrictEqual({
      kind: 'invalid',
      issues: [
        {
          path: ['path'],
          message: "write a path inside the skill's folder, such as references/fields.md",
        },
      ],
    });
  },
);

test("it gives everyone the assistant's skill in place of the owner's", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const ownerRead = await ctx.assistant.act('skills.read', { name: 'garden' });

  const version =
    ownerRead.kind === 'done' && ownerRead.value.kind === 'skill' ? ownerRead.value.version : '';

  await ctx.assistant.act('skills.write', {
    name: 'garden',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater at dawn.\n',
      },
    ],
  });

  const reads = await Promise.all([
    ctx.assistant.act('skills.read', { name: 'garden' }),
    ctx.owner.act('skills.read', { name: 'garden' }),
  ]);

  expect(reads).toMatchObject([
    { kind: 'done', value: { text: 'Water at dawn.\n' } },
    { kind: 'done', value: { text: 'Water at dawn.\n' } },
  ]);
});

test("it brings the owner's skill back when the owner retires the assistant's of the same name", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const ownerRead = await ctx.assistant.act('skills.read', { name: 'garden' });

  const version =
    ownerRead.kind === 'done' && ownerRead.value.kind === 'skill' ? ownerRead.value.version : '';

  await ctx.assistant.act('skills.write', {
    name: 'garden',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater at dawn.\n',
      },
    ],
  });

  await ctx.owner.act('skills.retire', { name: 'garden' });

  const read = await ctx.assistant.act('skills.read', { name: 'garden' });

  expect(read).toMatchObject({ kind: 'done', value: { text: 'Water.\n', version } });
});

test("it refuses the assistant's retirement of the owner's skill", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const retired = await ctx.assistant.act('skills.retire', { name: 'garden' });

  expect(retired).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'refused', reason: 'You can only retire an active skill you wrote yourself.' },
    sentence: 'You can only retire an active skill you wrote yourself.',
  });
});

test("it refuses the assistant's retirement of its own version of the owner's skill", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const read = await ctx.assistant.act('skills.read', { name: 'garden' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the skill was read');

  await ctx.assistant.act('skills.edit', {
    name: 'garden',
    version: read.value.version,
    append: 'Mulch.\n',
  });

  const retired = await ctx.assistant.act('skills.retire', { name: 'garden' });

  expect(retired).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      reason: "You can't retire this skill, because it stands in for one you didn't write.",
    },
    sentence: "You can't retire this skill, because it stands in for one you didn't write.",
  });
});

test("it refuses to restore the assistant's retired skill while the owner holds its name", async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  await ctx.assistant.act('skills.retire', { name: 'compost' });

  await ctx.owner.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Feeds the heap.\n---\nAdd leaves.\n',
      },
    ],
  });

  const restored = await ctx.assistant.act('skills.restore', { name: 'compost' });

  expect(restored).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      reason: 'You can only restore a skill you retired, and only while its name is free.',
    },
    sentence: 'You can only restore a skill you retired, and only while its name is free.',
  });
});

test('it refuses a write against a version another write replaced, and names the current version', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const first = await ctx.assistant.act('skills.read', { name: 'compost' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  const replaced = await ctx.assistant.act('skills.write', {
    name: 'compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
    ],
  });

  const stale = await ctx.assistant.act('skills.write', {
    name: 'compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it daily.\n',
      },
    ],
  });

  invariant(replaced.kind === 'done', 'the skill was written again');

  expect(stale).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'stale', name: 'compost', version: replaced.value.version },
    sentence: `compost is now at version ${replaced.value.version}, so nothing was written. Read it again before you change it.`,
  });
});

test("it refuses the assistant's write as stale once the owner changed the owner's skill", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const first = await ctx.assistant.act('skills.read', { name: 'garden' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  const replaced = await ctx.owner.act('skills.write', {
    name: 'garden',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater twice.\n',
      },
    ],
  });

  const stale = await ctx.assistant.act('skills.write', {
    name: 'garden',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater at dawn.\n',
      },
    ],
  });

  invariant(replaced.kind === 'done', 'the skill was written again');

  expect(stale).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'stale', name: 'garden', version: replaced.value.version },
    sentence: `garden is now at version ${replaced.value.version}, so nothing was written. Read it again before you change it.`,
  });
});

test('it answers unchanged for a write of the files the skill holds', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const first = await ctx.assistant.act('skills.read', { name: 'compost' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  const again = await ctx.assistant.act('skills.write', {
    name: 'compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  expect(again).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'unchanged', name: 'compost', version },
    sentence: 'The skill says that already, so nothing was written.',
  });
});

test('it refuses a skill whose SKILL.md has no frontmatter, and says why', async () => {
  const ctx = await setupTest();

  const written = await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [{ path: 'SKILL.md', text: 'Turn it.\n' }],
  });

  expect(written).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      problems: [
        'skills/compost/SKILL.md: the file does not open with YAML frontmatter between --- lines',
      ],
    },
    sentence:
      'skills/compost/SKILL.md: the file does not open with YAML frontmatter between --- lines',
  });
});

test('it appends to the instructions of a skill and keeps its frontmatter', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const first = await ctx.assistant.act('skills.read', { name: 'compost' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  await ctx.assistant.act('skills.edit', { name: 'compost', version, append: 'Keep it damp.\n' });

  const read = await ctx.assistant.act('skills.read', { name: 'compost', path: 'SKILL.md' });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\nKeep it damp.\n',
    },
  });
});

test('it refuses an edit that gives both body and append', async () => {
  const ctx = await setupTest();

  const edited = await ctx.assistant.act('skills.edit', {
    name: 'compost',
    version: 'v-1',
    body: 'Turn it.',
    append: 'Keep it damp.',
  });

  expect(edited).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: [], message: 'give body alone, or changes, append or both' }],
  });
});

test('it keeps a covered call waiting after a file read, and runs it once skills_read gave the instructions', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const gate = ctx.skilling.makeGate(ctx.testHost.host.readPorts);

  const signal = new AbortController().signal;

  const fileRead = await ctx.assistant.act('skills.read', {
    name: 'garden',
    path: 'beds/raised.md',
  });

  const fileValue = fileRead.kind === 'done' ? fileRead.value : null;
  const fileItems = ctx.skilling.listShownItems('skills.read', fileValue);

  const afterFile = await gate(
    {
      threadID: 'conversation',
      name: 'notebook_write',
      toolName: 'notebook_write',
      seenItems: fileItems,
    },
    signal,
  );

  const read = await ctx.assistant.act('skills.read', { name: 'garden' });

  const readValue = read.kind === 'done' ? read.value : null;
  const shownItems = ctx.skilling.listShownItems('skills.read', readValue);

  const afterInstructions = await gate(
    {
      threadID: 'conversation',
      name: 'notebook_write',
      toolName: 'notebook_write',
      seenItems: [...fileItems, ...shownItems],
    },
    signal,
  );

  expect({ fileItems, afterFile, shownItems, afterInstructions }).toStrictEqual({
    fileItems: [],
    afterFile: {
      kind: 'stop',
      text: expect.stringContaining('notebook_write did not run. The skill garden covers it.'),
      sources: [{ type: 'skills.skill', id: expect.any(String) }],
      shownItems: [expect.stringMatching(/^skills:.+@1$/u)],
    },
    shownItems: [expect.stringMatching(/^skills:.+@1$/u)],
    afterInstructions: { kind: 'run' },
  });
});

test("it lets a covered call run once the model holds the gate's own showing of the skill", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
    ],
  });

  const gate = ctx.skilling.makeGate(ctx.testHost.host.readPorts);

  const signal = new AbortController().signal;

  const first = await gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
    signal,
  );

  const seenItems = first.kind === 'stop' ? first.shownItems : [];

  const second = await gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems },
    signal,
  );

  expect(second).toStrictEqual({ kind: 'run' });
});

test("it lets a covered call run after the assistant read the owner's skill and edited it", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
    ],
  });

  const read = await ctx.assistant.act('skills.read', { name: 'garden' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the skill was read');

  const seenItems = ctx.skilling.listShownItems('skills.read', read.value);

  await ctx.assistant.act('skills.edit', {
    name: 'garden',
    version: read.value.version,
    append: 'Mulch.\n',
  });

  const gate = ctx.skilling.makeGate(ctx.testHost.host.readPorts);

  const decision = await gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({ kind: 'run' });
});

test('it erases the write, and both the instructions and the file the assistant read, when the owner forgets the skill', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const read = await ctx.assistant.act('skills.read', { name: 'garden' });

  await ctx.assistant.act('skills.read', { name: 'garden', path: 'beds/raised.md' });

  const [skill = { type: 'skills.skill', id: '' }] =
    read.kind === 'done' ? (read.sources ?? []) : [];

  const forgotten = await ctx.testHost.write(ctx.skilling.feature, (tx) =>
    tx.forget({ type: 'skills.skill', id: skill.id }),
  );

  const again = await ctx.assistant.act('skills.read', { name: 'garden' });

  expect({ forgotten, again }).toMatchObject({
    // the 2 reads, and the write that gave the text
    forgotten: { erasedResults: 3 },
    again: { kind: 'done', value: { kind: 'not-listed', skill: 'garden' } },
  });
});

test('it gives the catalog of the skills kept before a restart', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const fresh = await ctx.restart();

  const blocks = await fresh.testHost.host.readPorts((wired) =>
    fresh.skilling.catalog(
      wired,
      { threadID: 'conversation', contextWindow: 200_000, givenItems: [] },
      new AbortController().signal,
    ),
  );

  expect(blocks).toStrictEqual([
    {
      title: 'Skills',
      text: expect.stringContaining('- compost: Turns the heap.\n- garden: Plans a bed.\n'),
      sources: [
        { type: 'skills.skill', id: expect.any(String) },
        { type: 'skills.skill', id: expect.any(String) },
      ],
      shownItems: [expect.stringMatching(/^skills-catalog:[0-9a-f]{64}@1$/u)],
    },
  ]);
});

test('it lists the skills of both layers for the owner, with what each one is', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  await ctx.assistant.act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const listed = await ctx.owner.act('skills.list', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      skills: [
        {
          skillID: expect.any(String),
          name: 'compost',
          layer: 'assistant',
          state: 'in-force',
          isOn: true,
          description: 'Turns the heap.',
          version: expect.stringMatching(/^[0-9a-f]{64}$/u),
          number: 1,
          coveredTools: [],
          files: [],
        },
        {
          skillID: expect.any(String),
          name: 'garden',
          layer: 'yours',
          state: 'in-force',
          isOn: true,
          description: 'Plans a bed.',
          version: expect.stringMatching(/^[0-9a-f]{64}$/u),
          number: 1,
          coveredTools: [],
          files: ['beds/raised.md'],
        },
      ],
    },
    sources: [],
  });
});

test('it writes one skill and answers stale for the other of two writes of a new name at once', async () => {
  const ctx = await setupTest();

  const results = await Promise.all([
    ctx.assistant.act('skills.write', {
      name: 'compost',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
        },
      ],
    }),
    ctx.assistant.act('skills.write', {
      name: 'compost',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: compost\ndescription: Feeds the heap.\n---\nAdd leaves.\n',
        },
      ],
    }),
  ]);

  const kinds = results.map((result) =>
    result.kind === 'refused' ? result.refusal.kind : result.kind,
  );

  expect(kinds.toSorted()).toStrictEqual(['done', 'stale']);
});

test("it holds the assistant's skill for the owner, and lists nothing until the owner answers", async () => {
  const ctx = await setupTest();

  const written = await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const read = await ctx.assistant.act('skills.read', { name: 'held-compost' });

  expect({ written, read }).toStrictEqual({
    written: {
      kind: 'asked',
      actionID: expect.any(String),
      questionID: expect.any(String),
      shortID: expect.any(String),
      reason: { text: 'the owner approves each skill you write', credits: [] },
    },
    read: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'not-listed', skill: 'held-compost' },
      sources: [],
    },
  });
});

test('it withdraws the older card when the assistant proposes the same skill again in the same conversation', async () => {
  const ctx = await setupTest();

  const assistant = ctx.assistantIn('morning');

  for (const step of ['Turn it.', 'Turn it twice.']) {
    await assistant.act('skills.write', {
      name: 'held-compost',
      files: [
        {
          path: 'SKILL.md',
          text: `---\nname: held-compost\ndescription: Turns the heap.\n---\n${step}\n`,
        },
      ],
    });
  }

  const states = await ctx.readQuestionStates();

  expect(states).toStrictEqual(['withdrawn', 'open']);
});

test.each([
  ['in another conversation', 'evening', 'held-compost'],
  ['for another skill', 'morning', 'held-mulch'],
])(
  'it keeps the older card when the assistant proposes a skill %s',
  async (_case, threadID, name) => {
    const ctx = await setupTest();

    await ctx.assistantIn('morning').act('skills.write', {
      name: 'held-compost',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
        },
      ],
    });

    await ctx.assistantIn(threadID).act('skills.write', {
      name,
      files: [
        {
          path: 'SKILL.md',
          text: `---\nname: ${name}\ndescription: Turns the heap.\n---\nTurn it.\n`,
        },
      ],
    });

    const states = await ctx.readQuestionStates();

    expect(states).toStrictEqual(['open', 'open']);
  },
);

test.each([
  ['approves', 'approve', 'skill'],
  ['rejects', 'reject', 'not-listed'],
] as const)(
  "it lists the assistant's held skill only when the owner %s it",
  async (_case, choice, readKind) => {
    const ctx = await setupTest();

    await ctx.assistant.act('skills.write', {
      name: 'held-compost',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
        },
      ],
    });

    const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

    const [question] = questions.kind === 'done' ? questions.value : [];

    invariant(question?.description.kind === 'drawn', 'the held write has a question');

    await ctx.owner.act('kernel.answer', {
      questionID: question.id,
      choice,
      seenDescriptionVersion: question.description.version,
    });

    const read = await ctx.assistant.act('skills.read', { name: 'held-compost' });

    const kind = read.kind === 'done' ? read.value.kind : read.kind;

    expect(kind).toBe(readKind);
  },
);

test("it gives the assistant's held write the same impact at its check, its approval and its attempt", async () => {
  const ctx = await setupTest();

  const files = [
    {
      path: 'SKILL.md',
      text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
    },
  ];

  await ctx.assistant.act('skills.write', { name: 'held-compost', files });

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  const [question] = questions.kind === 'done' ? questions.value : [];

  invariant(question?.description.kind === 'drawn', 'the held write has a question');

  await ctx.owner.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const uses = ctx.assistantWrites[0]?.impact.uses;

  expect(uses).toStrictEqual([{ type: 'skills.skill', id: expect.any(String) }]);

  expect(ctx.assistantWrites.map((input) => [input.check.kind, input.impact.uses])).toStrictEqual([
    ['new', uses],
    ['answer', uses],
    ['answer', uses],
  ]);
});

test("it closes the assistant's held write once the owner writes a skill of that name", async () => {
  const ctx = await setupTest();

  const files = [
    {
      path: 'SKILL.md',
      text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
    },
  ];

  await ctx.assistant.act('skills.write', { name: 'held-compost', files });
  await ctx.owner.act('skills.write', { name: 'held-compost', files });

  const states = await ctx.readQuestionStates();

  expect(states).toStrictEqual(['withdrawn']);
});

test("it closes the assistant's held write over the owner's skill once the owner changes that skill, though the assistant retired one of that name", async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  await ctx.approveOpenQuestion();
  await ctx.assistant.act('skills.retire', { name: 'held-compost' });

  const owned = await ctx.owner.act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nFeed it.\n',
      },
    ],
  });

  invariant(owned.kind === 'done', "the owner's skill was written");

  const version = owned.value.version;

  const held = await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nFeed it weekly.\n',
      },
    ],
  });

  await ctx.owner.act('skills.write', {
    name: 'held-compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nFeed it daily.\n',
      },
    ],
  });

  const states = await ctx.readQuestionStates();

  expect({ held: held.kind, states }).toStrictEqual({
    held: 'asked',
    states: expect.toIncludeSameMembers(['answered', 'withdrawn']),
  });
});

test("it closes the card of a held write once the assistant's own skill of that name is forgotten", async () => {
  const ctx = await setupTest();

  const files = [
    {
      path: 'SKILL.md',
      text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
    },
  ];

  await ctx.assistant.act('skills.write', { name: 'held-compost', files });
  await ctx.approveOpenQuestion();

  const read = await ctx.assistant.act('skills.read', { name: 'held-compost' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the skill was read');

  const held = await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    version: read.value.version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
    ],
  });

  const [skill = { type: 'skills.skill', id: '' }] = read.sources ?? [];

  await ctx.owner.act('kernel.forget', { subject: skill });

  const states = await ctx.readQuestionStates();

  expect({ held: held.kind, states }).toStrictEqual({
    held: 'asked',
    states: expect.toIncludeSameMembers(['answered', 'withdrawn']),
  });
});

test('it erases a refusal that names a skill once the skill is forgotten', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  invariant(written.kind === 'done', 'the skill was written');

  const read = await ctx.owner.act('skills.read', { name: 'garden' });

  const refused = await ctx.assistant.act('skills.edit', {
    name: 'garden',
    version: 'v-1',
    append: 'Prune.',
  });

  invariant(read.kind === 'done' && refused.kind === 'refused', 'the edit was refused');

  const [skill = { type: 'skills.skill', id: '' }] = read.sources ?? [];

  await ctx.owner.act('kernel.forget', { subject: skill });

  const payloads = await ctx.testHost.readActionPayloads(refused.actionID);

  expect(payloads.settled).toStrictEqual({
    kind: 'erased',
    erasedAtMs: expect.any(Number),
    why: 'forget',
  });
});

test('it asks nobody about a write from a version the skill never had', async () => {
  const ctx = await setupTest();

  const refused = await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    version: 'v-1',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  expect({ refused, judged: ctx.assistantWrites }).toStrictEqual({
    refused: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'stale', name: 'held-compost', version: null },
      sentence:
        'There is no skill with that name, so nothing was written. Leave out version to write a new one.',
    },
    judged: [],
  });
});

test("it writes an approved skill into the assistant's own layer", async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  const [question] = questions.kind === 'done' ? questions.value : [];

  invariant(question?.description.kind === 'drawn', 'the held write has a question');

  await ctx.owner.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const listed = await ctx.owner.act('skills.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: { skills: [{ name: 'held-compost', layer: 'assistant', state: 'in-force' }] },
  });
});

test('it gives the catalog and the gate of each thread the skills of its own list', async () => {
  const ctx = await startSkillsHost({ lists: { attic: ['cellar'], shed: null } });

  await ctx.you().act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
    ],
  });

  const readPorts = ctx.testHost.host.readPorts;
  const gate = ctx.skilling.makeGate(readPorts);

  const signal = new AbortController().signal;

  const readThread = async (threadID: string) => {
    const blocks = await readPorts((wired) =>
      ctx.skilling.catalog(wired, { threadID, contextWindow: 200_000, givenItems: [] }, signal),
    );

    const decision = await gate(
      { threadID, name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
      signal,
    );

    return { skills: blocks.map((block) => block.sources.length), gate: decision.kind };
  };

  const conversation = await readThread('conversation');
  const attic = await readThread('attic');
  const shed = await readThread('shed');

  expect({ conversation, attic, shed }).toStrictEqual({
    conversation: { skills: [1], gate: 'stop' },
    attic: { skills: [0], gate: 'run' },
    shed: { skills: [], gate: 'run' },
  });
});

test("it answers no covered call when the read of the thread's skills fails", async () => {
  const ctx = await setupTest();

  const gate = ctx.skilling.makeGate(() => Promise.reject(new Error('the read failed')));

  const decision = gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
    new AbortController().signal,
  );

  await expect(decision).rejects.toThrow();
});
