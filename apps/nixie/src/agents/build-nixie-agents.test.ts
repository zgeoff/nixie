import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineFeature } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import type { RuleBody } from '@heynixie/rules';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeTestNote } from '../notebook/test-utils/write-test-note.ts';
import type { Nixie } from '../start/assemble-nixie.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import type { AddToNixie } from '../start/test-utils/start-test-nixie.ts';
import { stopTestNixie } from '../start/test-utils/stop-test-nixie.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

interface NewAgent {
  readonly tools: readonly string[];
  readonly memory?: boolean;
}

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-agents-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const running: { built: Nixie | null; nixie: NixieHost | null } = { built: null, nixie: null };

  const start = async (add?: AddToNixie) => {
    const started = await startTestNixie({
      config: { ...store, homeZone: 'UTC' },
      deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
      ...(add === undefined ? {} : { add }),
      onBuilt: (built) => {
        running.built = built;
      },
    });

    invariant(started.kind === 'started', 'the host did not start');

    const nixie = started.nixie;

    running.nixie = nixie;

    stack.defer(() => stopTestNixie(nixie));

    return nixie;
  };

  const readRunning = () => {
    invariant(running.built !== null && running.nixie !== null, 'nixie runs');

    return { built: running.built, nixie: running.nixie };
  };

  await start();

  return {
    start,
    readRunning,
    listAgents: async () => {
      const listed = await readRunning().nixie.you.act('agents.list', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value.agents;
    },

    // An agent that you create yourself, with the actor it acts as.
    createAgent: async (agent: NewAgent) => {
      const nixie = readRunning().nixie;
      const registry = readRunning().built.built.assistant.agents;

      const created = await nixie.you.act('agents.create', {
        name: 'Slate',
        tools: [...agent.tools],
        memory: agent.memory ?? false,
      });

      invariant(created.kind === 'done', () => `the create ended ${JSON.stringify(created)}`);

      const read = await nixie.host.readPorts((wired) =>
        registry.readAgent(wired, created.value.agentID),
      );

      invariant(read.kind === 'active', 'the new agent is active');

      return { agentID: created.value.agentID, actor: read.identity.actor };
    },
    setReminder: (actor: Actor) =>
      readRunning()
        .nixie.host.capability(actor, ['reminders.set'])
        .act('reminders.set', {
          name: 'Gate',
          note: 'Oil the gate',
          when: { at: systemClock.now() + 3_600_000 },
        }),
    writeRule: async (body: RuleBody) => {
      const written = await readRunning().nixie.you.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', () => `the rule ended ${JSON.stringify(written)}`);
    },
  };
}

test('it records the installed assistant as the first agent, once over two starts', async () => {
  const ctx = await setupTest();
  const before = await ctx.listAgents();

  await stopTestNixie(ctx.readRunning().nixie);

  await ctx.start();

  const after = await ctx.listAgents();

  expect({ before, after }).toStrictEqual({
    before: [
      { agentID: expect.any(String), name: 'the assistant', state: 'active', isOriginal: true },
    ],
    after: before,
  });
});

test("it asks you before the assistant's request for a new agent takes effect", async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;
  const assistant = nixie.host.capability(nixie.actors.assistant, ['agents.create']);

  const asked = await assistant.act('agents.create', { name: 'Slate' });
  const listed = await ctx.listAgents();

  expect({ kind: asked.kind, count: listed.length }).toStrictEqual({ kind: 'asked', count: 1 });
});

test("it asks you before an agent's request for another agent takes effect", async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['agents_create'] });

  const nixie = ctx.readRunning().nixie;

  const asked = await nixie.host
    .capability(agent.actor, ['agents.create'])
    .act('agents.create', { name: 'Flint' });

  const listed = await ctx.listAgents();

  expect({ kind: asked.kind, count: listed.length }).toStrictEqual({ kind: 'asked', count: 2 });
});

test.each([
  [{ name: 'wider', ruling: 'allow', impact: { widensAccess: true } }],
  [{ name: 'new-agents', ruling: 'allow', effects: ['agents.create'] }],
] satisfies [RuleBody][])(
  'it asks you about a new agent though a rule of yours allows it: %j',
  async (rule) => {
    const ctx = await setupTest();

    const nixie = ctx.readRunning().nixie;
    const assistant = nixie.host.capability(nixie.actors.assistant, ['agents.create']);

    await ctx.writeRule(rule);

    const asked = await assistant.act('agents.create', { name: 'Slate' });
    const listed = await ctx.listAgents();

    expect({ kind: asked.kind, count: listed.length }).toStrictEqual({ kind: 'asked', count: 1 });
  },
);

test("it shows your rules for the assistant on a new agent's card, as they bind it too", async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'no-reminders',
    ruling: 'deny',
    effects: ['reminders.set'],
    actors: [nixie.actors.assistant.id],
  });

  await nixie.host
    .capability(nixie.actors.assistant, ['agents.create'])
    .act('agents.create', { name: 'Slate' });

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the card has its description');

  expect(question.description.value.fields).toStrictEqual([
    { label: 'Shared memory', value: 'Off' },
    { label: 'Tools', value: 'None' },
    { label: 'With no tool', value: expect.stringContaining('Google accounts') },
    { label: 'Also bound by', value: 'Deny reminders.set.' },
  ]);
});

test('it words a condition about the assistant on the card by its name, never its ID', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'quiet-assistant',
    ruling: 'deny',
    effects: ['reminders.set'],
    condition: `actor == "${nixie.actors.assistant.id}"`,
    note: 'The assistant sets none.',
  });

  await nixie.host
    .capability(nixie.actors.assistant, ['agents.create'])
    .act('agents.create', { name: 'Slate' });

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the card has its description');

  expect(question.description.value.fields).toContainEqual({
    label: 'Also bound by',
    value: 'Deny reminders.set, when its condition holds. Condition: `actor` is "the assistant"',
  });
});

test('it makes the agent once you approve what a rule of yours would have allowed', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({ name: 'wider', ruling: 'allow', impact: { widensAccess: true } });

  await nixie.host
    .capability(nixie.actors.assistant, ['agents.create'])
    .act('agents.create', { name: 'Slate' });

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the card has its description');

  await nixie.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const listed = await ctx.listAgents();

  expect(listed.map((listedAgent) => listedAgent.name)).toStrictEqual(['the assistant', 'Slate']);
});

test('it gives an agent no allow that a rule gives the assistant', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget'] });

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'forget-notes',
    ruling: 'allow',
    actors: [nixie.actors.assistant.id],
    effects: ['notebook.forget'],
  });

  const first = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' });
  const second = await writeTestNote(nixie, { title: 'Bulbs', body: 'Rows.' });

  invariant(first.kind === 'done' && second.kind === 'done', 'both notes are written');

  const byAssistant = await nixie.host
    .capability(nixie.actors.assistant, ['notebook.forget'])
    .act('notebook.forget', { noteID: first.value.noteID, version: 1 });

  const byAgent = await nixie.host
    .capability(agent.actor, ['notebook.forget'])
    .act('notebook.forget', { noteID: second.value.noteID, version: 1 });

  expect({ byAssistant: byAssistant.kind, byAgent: byAgent.kind }).toStrictEqual({
    byAssistant: 'done',
    byAgent: 'asked',
  });
});

test('it lets a rule that names an agent allow what asks the assistant', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget'] });

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'forget-notes',
    ruling: 'allow',
    actors: [agent.actor.id],
    effects: ['notebook.forget'],
  });

  const note = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' });

  invariant(note.kind === 'done', 'the note is written');

  const byAgent = await nixie.host
    .capability(agent.actor, ['notebook.forget'])
    .act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  expect(byAgent.kind).toBe('done');
});

test('it lets an agent do with a tool it was given what a rule for every caller allows', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });
  const set = await ctx.setReminder(agent.actor);

  expect(set.kind).toBe('done');
});

test.each([
  ['deny', 'denied'],
  ['ask', 'asked'],
] as const)("it holds an agent to the assistant's %s as a ceiling", async (ruling, expected) => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'assistant-reminders',
    ruling,
    actors: [nixie.actors.assistant.id],
    effects: ['reminders.set'],
  });

  const set = await ctx.setReminder(agent.actor);

  expect(set.kind).toBe(expected);
});

test('it lets an agent have a tool that the assistant has and no task may be given', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['skills_write'] });

  const nixie = ctx.readRunning().nixie;

  const read = await nixie.you.act('agents.read', { agentID: agent.agentID });

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect(read.value.tools).toStrictEqual(['skills_write']);
});

test('it refuses an agent a tool it was not given, though its capability reaches it', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: [] });
  const set = await ctx.setReminder(agent.actor);

  expect(set).toMatchObject({
    kind: 'denied',
    reason: { text: "it is not among the agent's tools" },
  });
});

test.each([
  [false, 'denied'],
  [true, 'done'],
] as const)(
  'it gives the memory that a turn begins with to an agent with shared memory %s: %s',
  async (memory, expected) => {
    const ctx = await setupTest();
    const agent = await ctx.createAgent({ tools: [], memory });

    const nixie = ctx.readRunning().nixie;

    const read = await nixie.host
      .capability(agent.actor, ['memory.context'])
      .act('memory.context', { threadID: 'talk', opens: true, text: 'Seeds', given: [] });

    expect(read.kind).toBe(expected);
  },
);

test("it takes your assistant's memory tools from an agent whose shared memory you turn off, for good", async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['memory_recall', 'reminders_set'], memory: true });

  const nixie = ctx.readRunning().nixie;
  const agentID = agent.agentID;

  const off = await nixie.you.act('agents.edit', { agentID, version: 1, memory: false });
  const on = await nixie.you.act('agents.edit', { agentID, version: 2, memory: true });
  const settings = await nixie.you.act('agents.read', { agentID });

  expect([off, on, settings]).toMatchObject([
    { kind: 'done', value: { version: 2 } },
    { kind: 'done', value: { version: 3 } },
    { kind: 'done', value: { memory: true, tools: ['reminders_set'] } },
  ]);
});

test('it ends what a retired agent may do, with a capability it already holds and a new one', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });

  const nixie = ctx.readRunning().nixie;
  const held = nixie.host.capability(agent.actor, ['reminders.set']);

  const retired = await nixie.you.act('agents.retire', { agentID: agent.agentID });

  invariant(retired.kind === 'done', `the retirement ended ${retired.kind}`);

  const after = await held.act('reminders.set', {
    name: 'Gate',
    note: 'Oil the gate',
    when: { at: systemClock.now() + 3_600_000 },
  });

  expect(after.kind).toBe('revoked');
  expect(() => nixie.host.capability(agent.actor, ['reminders.set'])).toThrow('is retired');
});

test('it gives a restored agent none of its tools, and its earlier capability nothing', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });

  const nixie = ctx.readRunning().nixie;
  const held = nixie.host.capability(agent.actor, ['reminders.set']);

  await nixie.you.act('agents.retire', { agentID: agent.agentID });

  const restored = await nixie.you.act('agents.restore', { agentID: agent.agentID });

  invariant(restored.kind === 'done', () => `the restore ended ${JSON.stringify(restored)}`);

  const byHeld = await held.act('reminders.set', {
    name: 'Gate',
    note: 'Oil the gate',
    when: { at: systemClock.now() + 3_600_000 },
  });

  const byFresh = await ctx.setReminder(agent.actor);

  expect({ byHeld: byHeld.kind, byFresh }).toMatchObject({
    byHeld: 'revoked',
    byFresh: { kind: 'denied', reason: { text: "it is not among the agent's tools" } },
  });
});

test('it gives a forgotten agent no access at the next start', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });

  const forgotten = await ctx
    .readRunning()
    .nixie.you.act('agents.forget', { agentID: agent.agentID });

  invariant(forgotten.kind === 'done', () => `the forget ended ${JSON.stringify(forgotten)}`);

  await stopTestNixie(ctx.readRunning().nixie);

  await ctx.start();

  const listed = await ctx.listAgents();

  expect(listed.map((listedAgent) => listedAgent.name)).toStrictEqual(['the assistant']);

  expect(() => ctx.readRunning().nixie.host.capability(agent.actor, ['reminders.set'])).toThrow(
    'is retired',
  );
});

test.each([
  [[], 'active'],
  [['agents.retire'], 'retired'],
  [['agents.retire', 'agents.restore'], 'active'],
] as const)('it names an added agent beside the roles after %j, as %s', async (changes, state) => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: [] });

  const nixie = ctx.readRunning().nixie;

  for (const change of changes) {
    await nixie.you.act(change, { agentID: agent.agentID });
  }

  const listed = await nixie.you.act('kernel.actors', {});

  invariant(listed.kind === 'done', `the actors read ended ${listed.kind}`);

  expect(listed.value).toContainEqual({ ...agent.actor, state });
});

test('it names a forgotten agent under no name, so what it did keeps an actor', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: [] });

  const nixie = ctx.readRunning().nixie;

  await nixie.you.act('agents.forget', { agentID: agent.agentID });

  const listed = await nixie.you.act('kernel.actors', {});

  invariant(listed.kind === 'done', `the actors read ended ${listed.kind}`);

  expect(listed.value).toContainEqual({ id: agent.actor.id, label: 'an agent', state: 'retired' });
});

test('it withdraws the waiting card of an agent when you take its tool away', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget'] });

  const nixie = ctx.readRunning().nixie;

  const note = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' });

  invariant(note.kind === 'done', 'the note is written');

  const asked = await nixie.host
    .capability(agent.actor, ['notebook.forget'])
    .act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  invariant(asked.kind === 'asked', `the forget ended ${asked.kind}`);

  const edited = await nixie.you.act('agents.edit', {
    agentID: agent.agentID,
    version: 1,
    tools: [],
  });

  invariant(edited.kind === 'done', () => `the edit ended ${JSON.stringify(edited)}`);

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

  expect(open.value).toStrictEqual([]);
});

test('it lets an added agent withdraw the card its own work raised', async () => {
  const ctx = await setupTest();

  // A kind of work that names itself, as an assignment does.
  const shed = defineFeature<object>()({
    name: 'shed',
    subjects: { shift: { shortIDPrefix: 'shf', forget: 'plain', identifiesWork: true } },
    migrations: [],
  });

  await stopTestNixie(ctx.readRunning().nixie);

  await ctx.start(() => ({ features: [shed.feature({ operations: {} })], rows: {} }));

  const agent = await ctx.createAgent({ tools: ['notebook_forget'] });

  const nixie = ctx.readRunning().nixie;

  const note = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' });

  invariant(note.kind === 'done', 'the note is written');

  const working = nixie.host.capability(agent.actor, ['notebook.forget', 'kernel.withdraw'], {
    cause: [{ type: 'shed.shift', id: 'morning' }],
  });

  const asked = await working.act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  invariant(asked.kind === 'asked', `the forget ended ${asked.kind}`);

  const withdrawn = await working.act('kernel.withdraw', { proposalID: asked.shortID });
  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', `the questions read ended ${open.kind}`);
  invariant(withdrawn.kind === 'done', `the withdrawal ended ${withdrawn.kind}`);

  expect({ withdrawn: withdrawn.value, open: open.value }).toStrictEqual({
    withdrawn: { status: 'withdrawn' },
    open: [],
  });
});

test('it refuses a new name for the first agent, so every list reads its one name', async () => {
  const ctx = await setupTest();
  const [first] = await ctx.listAgents();

  invariant(first, 'the first agent is recorded');

  const nixie = ctx.readRunning().nixie;

  const edited = await nixie.you.act('agents.edit', {
    agentID: first.agentID,
    version: 1,
    name: 'Wren',
  });

  const listed = await ctx.listAgents();
  const actors = await nixie.you.act('kernel.actors', {});

  invariant(actors.kind === 'done', `the actors read ended ${actors.kind}`);

  expect({
    edited,
    listed,
    actor: actors.value.find((entry) => entry.id === nixie.actors.assistant.id),
  }).toStrictEqual({
    edited: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'original-agent', fields: ['name'] },
      sentence: "The first agent's name can't be set here. Leave it out.",
    }),
    listed: [first],
    actor: { ...nixie.actors.assistant, role: 'assistant' },
  });
});

test.each([['tasks_create'], ['tasks_change'], ['tasks_message']])(
  'it gives no agent %s, whose task would act as the assistant with tools of its own',
  async (tool) => {
    const ctx = await setupTest();

    const created = await ctx.readRunning().nixie.you.act('agents.create', {
      name: 'Slate',
      tools: [tool],
    });

    expect(created).toStrictEqual(
      expect.objectContaining({
        kind: 'refused',
        refusal: expect.objectContaining({ kind: 'unknown-tools', tools: [tool] }),
      }),
    );
  },
);

test.each([
  ['a tool the agent has', ['reminders_set'], 'done'],
  ['a tool the agent lacks', [], 'denied'],
] as const)(
  'it holds what runs under your assistant for an agent to its tools, for %s',
  async (_case, tools, expected) => {
    const ctx = await setupTest();
    const agent = await ctx.createAgent({ tools });

    const nixie = ctx.readRunning().nixie;

    const read = await nixie.host.readPorts((wired) =>
      ctx.readRunning().built.built.assistant.agents.readAgent(wired, agent.agentID),
    );

    invariant(read.kind === 'active' && read.identity.lifetime, 'the new agent has a lifetime');

    // A script of the agent runs as your assistant, with the agent's lifetime in its cause.
    const working = nixie.host.capability(nixie.actors.assistant, ['reminders.set'], {
      cause: [read.identity.lifetime],
    });

    const set = await working.act('reminders.set', {
      name: 'Gate',
      note: 'Oil the gate',
      when: { at: systemClock.now() + 3_600_000 },
    });

    expect(set.kind).toBe(expected);
  },
);

test("it asks about what runs for an agent as the agent's own call would be asked", async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget'] });

  const nixie = ctx.readRunning().nixie;

  // A rule that lets your assistant alone forget a note.
  await ctx.writeRule({
    name: 'assistant-forgets',
    ruling: 'allow',
    effects: ['notebook.forget'],
    actors: [nixie.actors.assistant.id],
  });

  const read = await nixie.host.readPorts((wired) =>
    ctx.readRunning().built.built.assistant.agents.readAgent(wired, agent.agentID),
  );

  invariant(read.kind === 'active' && read.identity.lifetime, 'the new agent has a lifetime');

  const note = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' });

  invariant(note.kind === 'done', 'the note is written');

  const forgot = await nixie.host
    .capability(nixie.actors.assistant, ['notebook.forget'], { cause: [read.identity.lifetime] })
    .act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  expect(forgot.kind).toBe('asked');
});

test('it knows each agent and its actor again at the next start', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });

  await stopTestNixie(ctx.readRunning().nixie);

  await ctx.start();

  const set = await ctx.setReminder(agent.actor);

  expect(set.kind).toBe('done');
});
