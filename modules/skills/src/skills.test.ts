import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { skills } from './skills.ts';
import { openThread } from './test-utils/open-thread.ts';
import type { ThreadSkills } from './types.ts';

async function setupTest() {
  const lists = new Map<string, ThreadSkills>();

  const current: { value: ReturnType<typeof skills> | null } = { value: null };

  const ctx = await startTestDistribution((given) => {
    const skilling = skills({
      isOwner: (actor) => actor.id === given.owner.id,
      readListed: (_wired, threadID) => {
        if (threadID === null) {
          return Promise.resolve(null);
        }

        const listed = lists.has(threadID) ? (lists.get(threadID) ?? null) : 'all';

        return Promise.resolve(listed);
      },
    });

    current.value = skilling;

    return { features: [skilling.feature] as const };
  });

  return Object.assign(ctx, {
    assistantIn: (threadID: string) => openThread(ctx, threadID),
    lists,
    readSkills: () => {
      invariant(current.value, 'skills started');

      return current.value;
    },
    readQuestionStates: async () => {
      const read = await ctx.kernel.capability().act('kernel.questions', {});

      invariant(read.kind === 'done', 'the questions were read');

      return read.value.map((question) => question.state.kind);
    },
  });
}

test("it gives the assistant the owner's skill with its version, its other files and the skill as the source", async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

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

test('it names the skill as the source when the assistant reads one of its files', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', {
    name: 'garden',
    path: 'beds/raised.md',
  });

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

    await ctx.owner.attempt('skills.write', {
      name: 'garden',
      files: [
        { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
        { path: 'beds/raised.md', text: 'Raised beds drain.' },
      ],
    });

    const read = await ctx.assistantIn('conversation').act('skills.read', input);

    expect(read).toMatchObject({ kind: 'done', value: { kind }, sources: [] });
  },
);

test.each([['./beds/raised.md'], ['beds//raised.md'], ['beds/../beds/raised.md']])(
  'it reads the file that the path %s names, and answers its plain path',
  async (path) => {
    const ctx = await setupTest();

    await ctx.owner.attempt('skills.write', {
      name: 'garden',
      files: [
        { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
        { path: 'beds/raised.md', text: 'Raised beds drain.' },
      ],
    });

    const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden', path });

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
    const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden', path });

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

test('it gives both callers the latest version after the assistant changes a saved skill', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const ownerRead = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  const version =
    ownerRead.kind === 'done' && ownerRead.value.kind === 'skill' ? ownerRead.value.version : '';

  await ctx.assistantIn('conversation').act('skills.write', {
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
    ctx.assistantIn('conversation').act('skills.read', { name: 'garden' }),
    ctx.owner.attempt('skills.read', { name: 'garden' }),
  ]);

  expect(reads).toMatchObject([
    { kind: 'done', value: { text: 'Water at dawn.\n' } },
    { kind: 'done', value: { text: 'Water at dawn.\n' } },
  ]);
});

test('it lets either caller retire or restore the same skill and reads it after restart', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const assistant = ctx.assistantIn('conversation');

  const retired = await assistant.act('skills.retire', { name: 'garden' });
  const missing = await assistant.act('skills.read', { name: 'garden' });
  const restoredByOwner = await ctx.owner.attempt('skills.restore', { name: 'garden' });

  await ctx.owner.attempt('skills.retire', { name: 'garden' });

  const restoredByAssistant = await assistant.act('skills.restore', { name: 'garden' });

  await ctx.restart();

  const restored = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  expect([retired, missing, restoredByOwner, restoredByAssistant, restored]).toMatchObject([
    { kind: 'done', value: { retired: true } },
    { kind: 'done', value: { kind: 'not-listed' } },
    { kind: 'done', value: { retired: false } },
    { kind: 'done', value: { retired: false } },
    { kind: 'done', value: { text: 'Water.\n' } },
  ]);
});

test('it refuses a write against a version another write replaced, and names the current version', async () => {
  const ctx = await setupTest();

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const first = await ctx.assistantIn('conversation').act('skills.read', { name: 'compost' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  const replaced = await ctx.assistantIn('conversation').act('skills.write', {
    name: 'compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
      },
    ],
  });

  const stale = await ctx.assistantIn('conversation').act('skills.write', {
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

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  const first = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  const replaced = await ctx.owner.attempt('skills.write', {
    name: 'garden',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater twice.\n',
      },
    ],
  });

  const stale = await ctx.assistantIn('conversation').act('skills.write', {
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

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const first = await ctx.assistantIn('conversation').act('skills.read', { name: 'compost' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  const again = await ctx.assistantIn('conversation').act('skills.write', {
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

  const written = await ctx.assistantIn('conversation').act('skills.write', {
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

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const first = await ctx.assistantIn('conversation').act('skills.read', { name: 'compost' });

  const version = first.kind === 'done' && first.value.kind === 'skill' ? first.value.version : '';

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'compost',
    version,
    append: 'Keep it damp.\n',
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', {
    name: 'compost',
    path: 'SKILL.md',
  });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\nKeep it damp.\n',
    },
  });
});

test('it refuses an edit that gives both body and append', async () => {
  const ctx = await setupTest();

  const edited = await ctx.assistantIn('conversation').act('skills.edit', {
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

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const gate = ctx.readSkills().makeGate(ctx.kernel.host.readPorts);

  const signal = new AbortController().signal;

  const fileRead = await ctx.assistantIn('conversation').act('skills.read', {
    name: 'garden',
    path: 'beds/raised.md',
  });

  const fileValue = fileRead.kind === 'done' ? fileRead.value : null;
  const fileItems = ctx.readSkills().listShownItems('skills.read', fileValue);

  const afterFile = await gate(
    {
      threadID: 'conversation',
      name: 'notebook_write',
      toolName: 'notebook_write',
      seenItems: fileItems,
    },
    signal,
  );

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  const readValue = read.kind === 'done' ? read.value : null;
  const shownItems = ctx.readSkills().listShownItems('skills.read', readValue);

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
      shownItems: [expect.stringMatching(/^skills:.+@1$/u)],
    },
    shownItems: [expect.stringMatching(/^skills:.+@1$/u)],
    afterInstructions: { kind: 'run' },
  });
});

test.each([
  ['a copy of the whole read', 'copy'],
  ['a read inside an array in a wrapper', 'wrapped'],
  ['a read inside a wrapper named skill', 'skillWrapper'],
  ['the exact text', 'exactText'],
] as const)('it credits returned skill instructions from %s', async (_name, returnShape) => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'kiln',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kiln\ndescription: Records a firing.\n---\nMeasure each shelf.\n',
      },
    ],
  });

  await ctx.owner.act('skills.write', {
    name: 'glaze',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: glaze\ndescription: Dips a pot.\n---\nStir before dipping.\n',
      },
    ],
  });

  const listed = await ctx.owner.act('skills.list', {});

  const skill = listed.skills.find((item) => item.name === 'kiln');

  invariant(
    typeof skill?.skillID === 'string' && skill.number !== null,
    'the stored skill has an ID and version',
  );

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'kiln' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the instructions were read');

  const returned = {
    copy: structuredClone(read.value),
    wrapped: { results: [read.value] },
    skillWrapper: { kind: 'skill', results: [read.value] },
    exactText: read.value.text,
  }[returnShape];

  expect(ctx.readSkills().listShownItems('skills.read', read.value, returned)).toStrictEqual([
    `skills:${skill.skillID}@${skill.number}`,
  ]);
});

test.each([
  ['a discarded read', 'discarded', 'skills.read'],
  ['shortened text', 'shortened', 'skills.read'],
  ['another skill', 'otherSkill', 'skills.read'],
  ['another version', 'otherVersion', 'skills.read'],
  ['another operation', 'wholeRead', 'skills.list'],
] as const)(
  'it gives no credit for returned skill instructions from %s',
  async (_name, returnShape, operation) => {
    const ctx = await setupTest();

    await ctx.owner.act('skills.write', {
      name: 'kiln',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: kiln\ndescription: Records a firing.\n---\nMeasure each shelf.\n',
        },
      ],
    });

    const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'kiln' });

    invariant(read.kind === 'done' && read.value.kind === 'skill', 'the instructions were read');

    const returned = {
      discarded: null,
      shortened: { ...read.value, text: 'Measure' },
      otherSkill: { ...read.value, skill: 'glaze' },
      otherVersion: { ...read.value, version: 'older' },
      wholeRead: read.value,
    }[returnShape];

    expect(ctx.readSkills().listShownItems(operation, read.value, returned)).toStrictEqual([]);
  },
);

test('it gives no credit for returned skill instructions from a file with the same text', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'kiln',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kiln\ndescription: Records a firing.\n---\nMeasure each shelf.\n',
      },
      { path: 'shelves.md', text: 'Measure each shelf.\n' },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', {
    name: 'kiln',
    path: 'shelves.md',
  });

  invariant(read.kind === 'done' && read.value.kind === 'file', 'the file was read');

  expect(ctx.readSkills().listShownItems('skills.read', read.value, read.value.text)).toStrictEqual(
    [],
  );
});

test('it gives no credit for returned skill instructions from a missing skill', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'kiln',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kiln\ndescription: Records a firing.\n---\nMeasure each shelf.\n',
      },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'glaze' });

  invariant(read.kind === 'done' && read.value.kind === 'not-listed', 'the skill was missing');

  expect(ctx.readSkills().listShownItems('skills.read', read.value)).toStrictEqual([]);
});

test('it gives no credit for returned skill instructions once the skill has been edited', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('skills.write', {
    name: 'kiln',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kiln\ndescription: Records a firing.\n---\nMeasure each shelf.\n',
      },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'kiln' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the instructions were read');

  const edited = await ctx.owner.attempt('skills.write', {
    name: 'kiln',
    version: read.value.version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kiln\ndescription: Records a firing.\n---\nLet the shelves cool.\n',
      },
    ],
  });

  invariant(
    edited.kind === 'done' && edited.value.version !== read.value.version,
    'the owner edited the instructions',
  );

  expect(ctx.readSkills().listShownItems('skills.read', read.value, read.value.text)).toStrictEqual(
    [],
  );
});

test("it lets a covered call run once the model holds the gate's own showing of the skill", async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
    ],
  });

  const gate = ctx.readSkills().makeGate(ctx.kernel.host.readPorts);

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

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the skill was read');

  const seenItems = ctx.readSkills().listShownItems('skills.read', read.value);

  await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: read.value.version,
    append: 'Mulch.\n',
  });

  const gate = ctx.readSkills().makeGate(ctx.kernel.host.readPorts);

  const decision = await gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems },
    new AbortController().signal,
  );

  expect(decision).toStrictEqual({ kind: 'run' });
});

test('it erases the skill itself after the assistant read its instructions and file', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  await ctx.assistantIn('conversation').act('skills.read', {
    name: 'garden',
    path: 'beds/raised.md',
  });

  const [skill = { type: 'skills.skill', id: '' }] =
    read.kind === 'done' ? (read.sources ?? []) : [];

  const forgotten = await ctx.kernel.write(ctx.readSkills().feature, (tx) =>
    tx.forget({ type: 'skills.skill', id: skill.id }),
  );

  const again = await ctx.assistantIn('conversation').act('skills.read', { name: 'garden' });

  expect({ forgotten, again }).toMatchObject({
    forgotten: { erasedEvents: 1 },
    again: { kind: 'done', value: { kind: 'not-listed', skill: 'garden' } },
  });
});

test('it gives the catalog of the skills kept before a restart', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  await ctx.restart();

  const blocks = await ctx.kernel.host.readPorts((wired) =>
    ctx
      .readSkills()
      .catalog(
        wired,
        { threadID: 'conversation', contextWindow: 200_000, givenItems: [] },
        new AbortController().signal,
      ),
  );

  expect(blocks).toStrictEqual([
    {
      title: 'Skills',
      text: expect.stringContaining('- compost: Turns the heap.\n- garden: Plans a bed.\n'),
      shownItems: [expect.stringMatching(/^skills-catalog:[0-9a-f]{64}@1$/u)],
    },
  ]);
});

test('it lists every saved skill with its files and version', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      { path: 'beds/raised.md', text: 'Raised beds drain.' },
    ],
  });

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const listed = await ctx.owner.attempt('skills.list', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      skills: [
        {
          skillID: expect.any(String),
          name: 'compost',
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
    ctx.assistantIn('conversation').act('skills.write', {
      name: 'compost',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n',
        },
      ],
    }),
    ctx.assistantIn('conversation').act('skills.write', {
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

  ctx.hold('skills.write');

  const written = await ctx.assistantIn('conversation').act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'held-compost' });

  expect({ written, read }).toStrictEqual({
    written: {
      kind: 'asked',
      actionID: expect.any(String),
      questionID: expect.any(String),
      shortID: expect.any(String),
      reason: { text: 'the test policy', credits: [] },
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

  ctx.hold('skills.write');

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

    ctx.hold('skills.write');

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
    const cards = await ctx.readOpenCards();

    expect({ states, operations: cards.map((card) => card.operation) }).toStrictEqual({
      states: ['open', 'open'],
      operations: ['skills.write', 'skills.write'],
    });
  },
);

test.each([
  ['approves', 'approve', 'skill'],
  ['rejects', 'reject', 'not-listed'],
] as const)(
  "it lists the assistant's held skill only when the owner %s it",
  async (_case, choice, readKind) => {
    const ctx = await setupTest();

    ctx.hold('skills.write');

    await ctx.assistantIn('conversation').act('skills.write', {
      name: 'held-compost',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
        },
      ],
    });

    const [card] = await ctx.readOpenCards();

    invariant(card?.description, 'the card was drawn');

    await ctx.answerCard(card, { choice });

    const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'held-compost' });

    const kind = read.kind === 'done' ? read.value.kind : read.kind;

    expect(kind).toBe(readKind);
  },
);

test("it closes the assistant's held write once the owner writes a skill of that name", async () => {
  const ctx = await setupTest();

  ctx.hold('skills.write');

  const files = [
    {
      path: 'SKILL.md',
      text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
    },
  ];

  await ctx.assistantIn('conversation').act('skills.write', { name: 'held-compost', files });

  ctx.release('skills.write');

  await ctx.owner.act('skills.write', { name: 'held-compost', files });

  const states = await ctx.readQuestionStates();

  expect(states).toStrictEqual(['withdrawn']);
});

test("it closes the assistant's held write over the owner's skill once the owner changes that skill", async () => {
  const ctx = await setupTest();

  ctx.hold('skills.write');

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const [card] = await ctx.readOpenCards();

  invariant(card?.description, 'the card was drawn');

  await ctx.answerCard(card, { choice: 'approve' });
  await ctx.assistantIn('conversation').act('skills.retire', { name: 'held-compost' });

  ctx.release('skills.write');

  const owned = await ctx.owner.attempt('skills.write', {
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

  ctx.hold('skills.write');

  const held = await ctx.assistantIn('conversation').act('skills.write', {
    name: 'held-compost',
    version,
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nFeed it weekly.\n',
      },
    ],
  });

  ctx.release('skills.write');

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

test('it leaves open the card of a held write once the skill of that name is forgotten', async () => {
  const ctx = await setupTest();

  ctx.hold('skills.write');

  const files = [
    {
      path: 'SKILL.md',
      text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
    },
  ];

  await ctx.assistantIn('conversation').act('skills.write', { name: 'held-compost', files });

  const [card] = await ctx.readOpenCards();

  invariant(card?.description, 'the card was drawn');

  await ctx.answerCard(card, { choice: 'approve' });

  const read = await ctx.assistantIn('conversation').act('skills.read', { name: 'held-compost' });

  invariant(read.kind === 'done' && read.value.kind === 'skill', 'the skill was read');

  const held = await ctx.assistantIn('conversation').act('skills.write', {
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

  await ctx.kernel.capability().act('kernel.forget', { subject: skill });

  const states = await ctx.readQuestionStates();

  expect({ held: held.kind, states }).toStrictEqual({
    held: 'asked',
    states: expect.toIncludeSameMembers(['answered', 'open']),
  });
});

test('it keeps a refusal that names a skill once the skill is forgotten', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      { path: 'SKILL.md', text: '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
    ],
  });

  invariant(written.kind === 'done', 'the skill was written');

  const read = await ctx.owner.attempt('skills.read', { name: 'garden' });

  const refused = await ctx.assistantIn('conversation').act('skills.edit', {
    name: 'garden',
    version: 'v-1',
    append: 'Prune.',
  });

  invariant(read.kind === 'done' && refused.kind === 'refused', 'the edit was refused');

  const [skill = { type: 'skills.skill', id: '' }] = read.sources ?? [];

  await ctx.kernel.capability().act('kernel.forget', { subject: skill });

  const payloads = await ctx.kernel.readActionPayloads(refused.actionID);

  expect(payloads.settled?.kind).toBe('present');
});

test('it lists the skill after the owner approves the write', async () => {
  const ctx = await setupTest();

  ctx.hold('skills.write');

  await ctx.assistantIn('conversation').act('skills.write', {
    name: 'held-compost',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: held-compost\ndescription: Turns the heap.\n---\nTurn it.\n',
      },
    ],
  });

  const [card] = await ctx.readOpenCards();

  invariant(card?.description, 'the card was drawn');

  await ctx.answerCard(card, { choice: 'approve' });

  const listed = await ctx.owner.attempt('skills.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: { skills: [{ name: 'held-compost', state: 'in-force' }] },
  });
});

test('it gives the catalog and the gate of each thread the skills of its own list', async () => {
  const ctx = await setupTest();

  ctx.lists.set('attic', ['cellar']);
  ctx.lists.set('shed', null);

  await ctx.owner.attempt('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook_write]\n---\nWater.\n',
      },
    ],
  });

  const readPorts = ctx.kernel.host.readPorts;
  const gate = ctx.readSkills().makeGate(readPorts);

  const signal = new AbortController().signal;

  const readThread = async (threadID: string) => {
    const blocks = await readPorts((wired) =>
      ctx.readSkills().catalog(wired, { threadID, contextWindow: 200_000, givenItems: [] }, signal),
    );

    const decision = await gate(
      { threadID, name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
      signal,
    );

    return { skills: blocks.map((block) => block.text.includes('- garden:')), gate: decision.kind };
  };

  const conversation = await readThread('conversation');
  const attic = await readThread('attic');
  const shed = await readThread('shed');

  expect({ conversation, attic, shed }).toStrictEqual({
    conversation: { skills: [true], gate: 'stop' },
    attic: { skills: [false], gate: 'run' },
    shed: { skills: [], gate: 'run' },
  });
});

test("it answers no covered call when the read of the thread's skills fails", async () => {
  const ctx = await setupTest();

  const gate = ctx.readSkills().makeGate(() => Promise.reject(new Error('the read failed')));

  const decision = gate(
    { threadID: 'conversation', name: 'notebook_write', toolName: 'notebook_write', seenItems: [] },
    new AbortController().signal,
  );

  await expect(decision).rejects.toThrow();
});
