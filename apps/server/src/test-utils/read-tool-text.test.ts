import { expect, test } from 'bun:test';
import { featureIDs } from '@heynixie/contract';
import { collectModelNameFailures } from './collect-model-name-failures';
import { collectToolTextFailures } from './collect-tool-text-failures';
import { readToolText } from './read-tool-text';
import { toolTextExemptions } from './tool-text-exemptions';

async function setupTest() {
  const text = await readToolText();

  return { ...text, failures: collectToolTextFailures(text.tools) };
}

test('it has every feature that adds a tool on, so the checks see every tool', async () => {
  const ctx = await setupTest();

  expect(ctx.features.toSorted()).toStrictEqual(
    featureIDs.filter((feature) => feature !== 'spend').toSorted(),
  );
});

test('it loads exactly the tools that most turns need or that the assistant must call at once', async () => {
  const ctx = await setupTest();

  expect(
    ctx.tools
      .filter((tool) => tool.loaded)
      .map((tool) => tool.name)
      .toSorted(),
  ).toStrictEqual([
    'call.hang_up',
    'log.read',
    'memory.edit',
    'memory.recall',
    'memory.remember',
    'notebook.edit',
    'notebook.find',
    'notebook.read',
    'notebook.write',
    'reminder.list',
    'reminder.set',
    'skill.read',
    'task.list',
    'task.message',
    'task.report',
    'time.now',
    'turn.end_silently',
    'web.fetch',
    'web.search',
  ]);
});

test('it offers model.list on demand', async () => {
  const ctx = await setupTest();

  expect(ctx.tools.find((tool) => tool.name === 'model.list')?.loaded).toBeFalse();

  expect(ctx.tools.find((tool) => tool.name === 'task.define')?.input).toMatchObject({
    properties: { model: { description: expect.stringContaining('model.list') } },
  });
});

test('it keeps the handoff between reminders and scheduled work brief', async () => {
  const ctx = await setupTest();

  expect(ctx.tools.find((tool) => tool.name === 'reminder.set')?.description).toBe(
    'Sets a one-off or repeating reminder and returns its ID and next occurrences. When it ' +
      'fires, the reminder comes to this conversation for you to pass on. Use task.define for scheduled work.',
  );
});

test('it tells skill authors how to cover tools and what happens on the first call', async () => {
  const ctx = await setupTest();

  const description = ctx.tools.find((tool) => tool.name === 'skill.write')?.description;

  expect(description).toContain('SKILL.md frontmatter');
  expect(description).toContain('64 exact tool names under covered-tools');
  expect(description).toContain('your first valid call');
  expect(description).toContain('show you the skill instead of running the tool');
  expect(description).toContain('deciding whether to retry');
  expect(description).not.toContain('harness');
  expect(description).toContain('24,000 UTF-16 code units');
});

test('it reads the tools that only a definitions export adds', async () => {
  const ctx = await setupTest();

  expect(ctx.tools.map((tool) => tool.name)).toIncludeAllMembers(['prompt.write', 'skill.vendor']);
});

test('it lets the assistant find connection.list on demand', async () => {
  const ctx = await setupTest();

  expect(ctx.tools.find((tool) => tool.name === 'connection.list')?.loaded).toBeFalse();
});

test('it reads no worker.run, because nixie has no workers', async () => {
  const ctx = await setupTest();

  expect(ctx.tools.map((tool) => tool.name)).not.toContain('worker.run');
});

test('it registers no tool whose whole name is one that the provider package renames on a Claude plan token', async () => {
  const ctx = await setupTest();

  // the tool names that @earendil-works/pi-ai 1.8.0 renames, in any case, on a plan token
  const renamed = new Set([
    'read',
    'write',
    'edit',
    'bash',
    'grep',
    'glob',
    'askuserquestion',
    'enterplanmode',
    'exitplanmode',
    'killshell',
    'notebookedit',
    'skill',
    'task',
    'taskoutput',
    'todowrite',
    'webfetch',
    'websearch',
  ]);

  expect(
    ctx.tools.map((tool) => tool.name).filter((name) => renamed.has(name.toLowerCase())),
  ).toStrictEqual([]);
});

test('it registers no 2 tools that reach the model under one name, and no name too long for a model API', async () => {
  const ctx = await setupTest();

  expect(collectModelNameFailures(ctx.tools.map((tool) => tool.name))).toStrictEqual([]);
});

test('it finds no tool text that breaks a rule, beyond the fields in the exemption list', async () => {
  const ctx = await setupTest();

  const exempt = new Set(
    toolTextExemptions.map((entry) => `${entry.tool} ${entry.rule} ${entry.path}`),
  );

  const unexpected = ctx.failures.filter(
    (failure) => !exempt.has(`${failure.tool} ${failure.rule} ${failure.path}`),
  );

  expect(unexpected.map((failure) => failure.message)).toStrictEqual([]);
});

test('it keeps no entry in the exemption list that has stopped breaking its rule', async () => {
  const ctx = await setupTest();

  const failing = new Set(
    ctx.failures.map((failure) => `${failure.tool} ${failure.rule} ${failure.path}`),
  );

  const fixed = toolTextExemptions.filter(
    (entry) => !failing.has(`${entry.tool} ${entry.rule} ${entry.path}`),
  );

  expect(
    fixed.map(
      (entry) => `remove ${entry.tool} ${entry.path} (${entry.rule}) from the exemption list`,
    ),
  ).toStrictEqual([]);
});

test.each(['image.read', 'image.draw', 'image.import', 'computer.browser_screenshot'])(
  'it describes %s without relying on hidden image capacity fields',
  async (name) => {
    const ctx = await setupTest();

    const tool = ctx.tools.find((candidate) => candidate.name === name);

    expect(tool?.description).toBeString();

    expect(tool?.description).not.toMatch(
      /isShown|roomLeft|session has room|new session with room/iu,
    );
  },
);

test('it distinguishes the private drawing preview from sending a picture in the chat', async () => {
  const ctx = await setupTest();

  const tool = ctx.tools.find((candidate) => candidate.name === 'image.draw');

  expect(tool?.description).toInclude('Only you see the preview, if it fits.');
  expect(tool?.description).toInclude('to show a picture in the chat, use file.send.');
  expect(tool?.description).toInclude('sees a picture in the chat only when you send it.');
});
