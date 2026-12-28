import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  const start = async () => {
    const started = await startTestNixie({
      config: { ...store, homeZone: 'UTC' },
      deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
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

test('it knows each agent and its actor again at the next start', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });

  await stopTestNixie(ctx.readRunning().nixie);

  await ctx.start();

  const set = await ctx.setReminder(agent.actor);

  expect(set.kind).toBe('done');
});
