import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field as inputField } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import type { RuleInput } from '@heynixie/rules';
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
import { readAgentID } from '../test-utils/read-agent-id.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

interface NewAgent {
  readonly tools: readonly string[];
  readonly memory?: boolean;
}

interface ReminderInbox {
  readonly threadID: string;
  readonly inboxID: string;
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
        name: 'Juniper',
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
    openReminderThread: async (agentID: string) => {
      const nixie = readRunning().nixie;

      const opened = await nixie.you.act('conversation.create-thread', {
        agentID: inputField.id('agents.agent').parse(agentID),
        message: 'Keep track of the gate here.',
      });

      invariant(opened.kind === 'done', () => JSON.stringify(opened));

      const threadID = inputField.id('conversation.thread').parse(opened.value.threadID);

      const thread = await nixie.you.act('conversation.read-thread', { threadID });

      invariant(thread.kind === 'done', () => JSON.stringify(thread));

      const [participant] = thread.value.thread.participants;

      invariant(participant?.agentID === agentID, 'the requested agent has an inbox');

      return { threadID, inboxID: participant.inboxID };
    },
    setReminder: (actor: Actor, destination: ReminderInbox) =>
      readRunning()
        .nixie.host.capability(actor, ['reminders.set'], {
          cause: [{ type: 'threads.thread', id: destination.inboxID }],
        })
        .act('reminders.set', {
          threadID: destination.threadID,
          name: 'Gate',
          note: 'Oil the gate',
          when: { at: systemClock.now() + 3_600_000 },
        }),
    writeRule: async (body: RuleInput) => {
      const written = await readRunning().nixie.you.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', () => `the rule ended ${JSON.stringify(written)}`);
    },
  };
}

test("it asks you before the assistant's request for a new agent takes effect", async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;
  const assistant = nixie.host.capability(nixie.actors.assistant, ['agents.create']);

  const asked = await assistant.act('agents.create', { name: 'Juniper' });
  const listed = await ctx.listAgents();

  expect({ kind: asked.kind, count: listed.length }).toStrictEqual({ kind: 'asked', count: 1 });
});

test("it asks you before an agent's request for another agent takes effect", async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['agents_create'] });

  const nixie = ctx.readRunning().nixie;

  const asked = await nixie.host
    .capability(agent.actor, ['agents.create'])
    .act('agents.create', { name: 'Sedge' });

  const listed = await ctx.listAgents();

  expect({ kind: asked.kind, count: listed.length }).toStrictEqual({ kind: 'asked', count: 2 });
});

test.each([
  [{ name: 'wider', ruling: 'allow', impact: { widensAccess: true } }],
  [{ name: 'new-agents', ruling: 'allow', effects: ['agents.create'] }],
] satisfies [RuleInput][])(
  'it asks you about a new agent though a rule of yours allows it: %j',
  async (rule) => {
    const ctx = await setupTest();

    const nixie = ctx.readRunning().nixie;
    const assistant = nixie.host.capability(nixie.actors.assistant, ['agents.create']);

    await ctx.writeRule(rule);

    const asked = await assistant.act('agents.create', { name: 'Juniper' });
    const listed = await ctx.listAgents();

    expect({ kind: asked.kind, count: listed.length }).toStrictEqual({ kind: 'asked', count: 1 });
  },
);

test('it gives an agent every tool and memory when nobody chose, and its clone the same', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;
  const registry = ctx.readRunning().built.built.assistant.agents;

  const created = await nixie.you.act('agents.create', { name: 'Sedge' });

  invariant(created.kind === 'done');

  const cloned = await nixie.you.act('agents.clone', {
    agentID: created.value.agentID,
    name: 'Rush',
  });

  invariant(cloned.kind === 'done');

  const agents = await ctx.listAgents();

  const [original, ...added] = agents.map((agent) => ({
    memory: agent.memory,
    tools: agent.tools,
    usesDefaultTools: agent.usesDefaultTools,
  }));

  const read = await nixie.host.readPorts((wired) =>
    registry.readAgent(wired, created.value.agentID),
  );

  expect({ added, read }).toMatchObject({
    added: [original, original],
    read: { access: { kind: 'distribution' }, profile: { hasMemory: true } },
  });
});

test('it gives an agent what you chose alone, and everything again once you ask for it', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const agent = await ctx.createAgent({ tools: [] });

  const readChosen = async () => {
    const agents = await ctx.listAgents();

    const found = agents.find((one) => one.agentID === agent.agentID);

    return { memory: found?.memory, count: found?.tools?.length, every: found?.usesDefaultTools };
  };

  const chosen = await readChosen();

  const agentID = inputField.id('agents.agent').parse(agent.agentID);

  const widened = await nixie.you.act('agents.edit', { agentID, tools: null, memory: true });

  invariant(widened.kind === 'done', () => JSON.stringify(widened));

  const every = await readChosen();
  const narrowed = await nixie.you.act('agents.edit', { agentID, tools: ['notebook_read'] });

  invariant(narrowed.kind === 'done', () => JSON.stringify(narrowed));

  const last = await readChosen();
  const [original] = await ctx.listAgents();

  expect({ chosen, every, last }).toStrictEqual({
    chosen: { memory: false, count: 0, every: undefined },
    every: { memory: true, count: original?.tools?.length, every: true },
    last: { memory: true, count: 1, every: undefined },
  });
});

test('it gives a limited agent the usual access again once you ask for it', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const created = await nixie.you.act('agents.create', {
    name: 'Juniper',
    accounts: [],
    skills: [],
    places: ['host kiln.example'],
  });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const agentID = created.value.agentID;

  const edited = await nixie.you.act('agents.edit', {
    agentID,
    accounts: null,
    skills: null,
    places: null,
  });

  invariant(edited.kind === 'done', () => JSON.stringify(edited));

  const read = await nixie.host.readPorts((wired) =>
    ctx.readRunning().built.built.assistant.agents.readAgent(wired, agentID),
  );

  expect(read).toMatchObject({ profile: { accounts: null, skills: null, places: null } });
});

test.each([
  ['accounts', { label: 'Accounts', value: 'Connected accounts under the usual rules' }],
  ['skills', { label: 'Skills', value: 'All enabled skills' }],
  ['places', { label: 'Places', value: 'Usual place rules everywhere' }],
] as const)(
  'it asks you before an agent gets the usual %s again, and says so on the card',
  async (limit, line) => {
    const ctx = await setupTest();

    const nixie = ctx.readRunning().nixie;

    const agent = await ctx.createAgent({ tools: ['agents_edit'] });
    const limited = await nixie.you.act('agents.edit', { agentID: agent.agentID, [limit]: [] });

    invariant(limited.kind === 'done', () => JSON.stringify(limited));

    const asked = await nixie.host
      .capability(agent.actor, ['agents.edit'])
      .act('agents.edit', { agentID: agent.agentID, [limit]: null });

    const open = await nixie.you.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done');

    expect({ asked, cards: open.value }).toMatchObject({
      asked: { kind: 'asked', reason: { text: 'it widens access, so it always asks' } },
      cards: [{ description: { value: { fields: [line] } } }],
    });
  },
);

test('it keeps the waiting question of an agent that you give every tool', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const agent = await ctx.createAgent({ tools: ['agents_create'] });

  await nixie.host
    .capability(agent.actor, ['agents.create'])
    .act('agents.create', { name: 'Rush' });

  const agentID = inputField.id('agents.agent').parse(agent.agentID);

  const widened = await nixie.you.act('agents.edit', { agentID, tools: null });

  invariant(widened.kind === 'done', () => JSON.stringify(widened));

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done');

  expect(questions.value).toHaveLength(1);
});

test('it shows what a new agent may do on its card, and no rule that names the assistant alone', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'no-reminders',
    ruling: 'deny',
    effects: ['reminders.set'],
    agents: [await readAgentID(nixie)],
  });

  await nixie.host
    .capability(nixie.actors.assistant, ['agents.create'])
    .act('agents.create', { name: 'Juniper', accounts: [], skills: [], places: [] });

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the card has its description');

  expect(question.description.value.fields).toStrictEqual([
    { label: 'Memory', value: 'On, and read as each of its turns begins' },
    { label: 'Tools', value: 'Every tool, with each one nixie gains later' },
    { label: 'Accounts', value: 'None' },
    { label: 'Skills', value: 'None' },
    { label: 'Places', value: 'External places need approval or a rule' },
    { label: 'With no tool', value: expect.stringContaining('Google accounts') },
  ]);
});

test.each([
  {
    settings: {},
    accountLabel: 'Connected accounts under the usual rules',
    skillLabel: 'All enabled skills',
    placeLabel: 'Usual place rules everywhere',
  },
  {
    settings: { accounts: [], skills: ['bookbinding'], places: ['host bindery.example'] },
    accountLabel: 'None',
    skillLabel: 'bookbinding',
    placeLabel: 'host bindery.example',
  },
] satisfies {
  settings: { accounts?: string[]; skills?: string[]; places?: string[] };
  accountLabel: string;
  skillLabel: string;
  placeLabel: string;
}[])('it shows and saves a new agent’s settings with $placeLabel', async (row) => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const requester = await ctx.createAgent({ tools: ['agents_create'] });

  const skill = await nixie.you.act('skills.write', {
    name: 'bookbinding',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: bookbinding\ndescription: Bind loose pages.\n---\nFold each sheet in half.\n',
      },
    ],
  });

  invariant(skill.kind === 'done');

  const limited = await nixie.you.act('agents.edit', {
    agentID: requester.agentID,
    accounts: [],
    skills: [],
    places: ['host ceramics.example'],
  });

  invariant(limited.kind === 'done');

  const asked = await nixie.host
    .capability(requester.actor, ['agents.create'])
    .act('agents.create', { name: 'Sedge', ...row.settings });

  invariant(asked.kind === 'asked');

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done');

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn');

  const widened = await nixie.you.act('agents.edit', {
    agentID: requester.agentID,
    places: ['host ceramics.example', 'host framing.example'],
  });

  invariant(widened.kind === 'done');

  const answer = await nixie.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const agents = await ctx.listAgents();

  const created = agents.find((agent) => agent.name === 'Sedge');

  invariant(created);
  invariant(answer.kind === 'done');

  expect({
    fields: question.description.value.fields.filter((field) =>
      ['Accounts', 'Skills', 'Places'].includes(field.label),
    ),
    answer: answer.value.kind,
    accounts: created.accounts,
    skills: created.skills,
    places: created.places,
  }).toStrictEqual({
    fields: [
      { label: 'Accounts', value: row.accountLabel },
      { label: 'Skills', value: row.skillLabel },
      { label: 'Places', value: row.placeLabel },
    ],
    answer: 'answered',
    accounts: row.settings.accounts,
    skills: row.settings.skills,
    places: row.settings.places,
  });
});

test('it makes the agent once you approve what a rule of yours would have allowed', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({ name: 'wider', ruling: 'allow', impact: { widensAccess: true } });

  await nixie.host
    .capability(nixie.actors.assistant, ['agents.create'])
    .act('agents.create', { name: 'Juniper' });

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

  expect(listed.map((listedAgent) => listedAgent.name)).toStrictEqual(['the assistant', 'Juniper']);
});

test('it gives an agent no allow that a rule gives the assistant', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget', 'notebook_write'] });

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'forget-notes',
    ruling: 'allow',
    agents: [await readAgentID(nixie)],
    effects: ['notebook.forget'],
  });

  const first = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' });
  const second = await writeTestNote(nixie, { title: 'Bulbs', body: 'Rows.' }, agent.actor);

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
  const agent = await ctx.createAgent({ tools: ['notebook_forget', 'notebook_write'] });

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'forget-notes',
    ruling: 'allow',
    agents: [agent.agentID],
    effects: ['notebook.forget'],
  });

  const note = await writeTestNote(nixie, { title: 'Seeds', body: 'Rows.' }, agent.actor);

  invariant(note.kind === 'done', 'the note is written');

  const byAgent = await nixie.host
    .capability(agent.actor, ['notebook.forget'])
    .act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  expect(byAgent.kind).toBe('done');
});

test('it lets an agent do with a tool it was given what a rule for every caller allows', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });
  const destination = await ctx.openReminderThread(agent.agentID);
  const set = await ctx.setReminder(agent.actor, destination);

  expect(set.kind).toBe('done');
});

test.each(['deny', 'ask'] as const)(
  'it leaves an agent out of a rule to %s that names the assistant alone',
  async (ruling) => {
    const ctx = await setupTest();
    const agent = await ctx.createAgent({ tools: ['reminders_set'] });
    const destination = await ctx.openReminderThread(agent.agentID);

    const nixie = ctx.readRunning().nixie;

    await ctx.writeRule({
      name: 'assistant-reminders',
      ruling,
      agents: [await readAgentID(nixie)],
      effects: ['reminders.set'],
    });

    const set = await ctx.setReminder(agent.actor, destination);

    expect(set.kind).toBe('done');
  },
);

test('it edits the installed profile while keeping its actor over a restart', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const [original] = await ctx.listAgents();

  invariant(original);

  const edit = await nixie.you.act('agents.edit', {
    agentID: original.agentID,
    name: 'Larch',
    model: 'careful',
    memory: false,
  });

  invariant(edit.kind === 'done');

  await stopTestNixie(nixie);

  const restarted = await ctx.start();

  const currentRegistry = ctx.readRunning().built.built.assistant.agents;

  const profile = await restarted.host.readPorts((wired) =>
    currentRegistry.readAgent(wired, original.agentID),
  );

  expect(profile).toStrictEqual({
    kind: 'active',
    identity: {
      agentID: original.agentID,
      actor: { id: nixie.actors.assistant.id, label: 'Larch' },
      isOriginal: true,
      lifetime: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Larch',
      model: 'careful',
      hasMemory: false,
      accounts: null,
      skills: null,
      places: null,
      persona: null,
      instructions: null,
      version: 2,
    },
    access: { kind: 'distribution' },
  });
});

test('it copies access settings on clone and keeps them when an edit omits them', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const skill = await nixie.you.act('skills.write', {
    name: 'glazing',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: glazing\ndescription: Glaze clay bowls.\n---\nGlaze the rim first.\n',
      },
    ],
  });

  invariant(skill.kind === 'done', () => JSON.stringify(skill));

  const created = await nixie.you.act('agents.create', {
    name: 'Birch',
    tools: ['skills_read'],
    accounts: [],
    skills: [],
    places: ['host kiln.example'],
  });

  invariant(created.kind === 'done');

  const cloned = await nixie.you.act('agents.clone', {
    name: 'Pear',
    agentID: created.value.agentID,
  });

  invariant(cloned.kind === 'done');

  const edited = await nixie.you.act('agents.edit', {
    agentID: cloned.value.agentID,
    name: 'Maple',
  });

  invariant(edited.kind === 'done');

  const actor = ctx
    .readRunning()
    .built.built.assistant.agents.directory.listActors()
    .find((entry) => entry.actor.label === 'Maple')?.actor;

  invariant(actor);

  const read = await nixie.host
    .capability(actor, ['skills.read'])
    .act('skills.read', { name: 'glazing' });

  const agents = await ctx.listAgents();

  const copy = agents.find((agent) => agent.agentID === cloned.value.agentID);

  invariant(copy);

  expect({ accounts: copy.accounts, skills: copy.skills, places: copy.places }).toStrictEqual({
    accounts: [],
    skills: [],
    places: ['host kiln.example'],
  });

  expect(read).toMatchObject({ kind: 'done', value: { kind: 'not-listed', skill: 'glazing' } });
});

test.each([
  ['allow', 'done'],
  ['deny', 'denied'],
] as const)('it follows a standing %s rule when an agent adds a place', async (ruling, outcome) => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const agent = await ctx.createAgent({ tools: ['agents_edit'] });
  const limited = await nixie.you.act('agents.edit', { agentID: agent.agentID, places: [] });

  invariant(limited.kind === 'done');

  await ctx.writeRule({
    name: 'Change settings',
    ruling,
    agents: [agent.agentID],
    effects: ['agents.edit'],
  });

  const changed = await nixie.host.capability(agent.actor, ['agents.edit']).act('agents.edit', {
    agentID: agent.agentID,
    places: ['host ceramics.example'],
  });

  expect(changed.kind).toBe(outcome);
});

test('it can retire the installed agent after choosing another default', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: [] });

  const running = ctx.readRunning();
  const nixie = running.nixie;

  const [original] = await ctx.listAgents();

  invariant(original);

  const chosen = await nixie.you.act('agents.choose-default', { agentID: agent.agentID });

  invariant(chosen.kind === 'done');

  const oldCapability = nixie.host.capability(nixie.actors.assistant, ['agents.list']);

  const retired = await nixie.you.act('agents.retire', { agentID: original.agentID });
  const oldResult = await oldCapability.act('agents.list', {});

  await stopTestNixie(nixie);

  const restarted = await ctx.start();

  const selected = await restarted.host.readPorts(
    ctx.readRunning().built.built.assistant.agents.readDefault,
  );

  expect({ retired: retired.kind, oldResult: oldResult.kind, selected }).toStrictEqual({
    retired: 'done',
    oldResult: 'revoked',
    selected: agent.agentID,
  });
});

test('it prevents retirement while an agent is the current default', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const [original] = await ctx.listAgents();

  invariant(original);

  const retired = await nixie.you.act('agents.retire', { agentID: original.agentID });

  expect(retired.kind).toBe('refused');
});

test('it withdraws an open approval after the agent loses the tool', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget', 'notebook_write'] });

  const nixie = ctx.readRunning().nixie;

  const note = await writeTestNote(
    nixie,
    { title: 'Packing list', body: 'Two rolls of tape.' },
    agent.actor,
  );

  invariant(note.kind === 'done');

  const capability = nixie.host.capability(agent.actor, ['notebook.forget']);

  const asked = await capability.act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  invariant(asked.kind === 'asked');

  const edited = await nixie.you.act('agents.edit', { agentID: agent.agentID, tools: [] });

  invariant(edited.kind === 'done');

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done');

  expect(open.value).toStrictEqual([]);
});

test('it previews approvals and scheduled threads on the retirement card and keeps the thread reminder', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['notebook_forget', 'notebook_write'] });
  const destination = await ctx.openReminderThread(agent.agentID);

  const nixie = ctx.readRunning().nixie;
  const agentID = inputField.id('agents.agent').parse(agent.agentID);
  const when = { at: systemClock.now() + 3_600_000 };

  const reminder = await nixie.you.act('reminders.set', {
    threadID: destination.threadID,
    name: 'Check the hinge',
    note: 'Check whether the gate closes.',
    when,
  });

  const schedule = await nixie.you.act('conversation.schedule', {
    agentID,
    message: 'Inspect the latch.',
    when,
  });

  invariant(reminder.kind === 'done' && schedule.kind === 'done');

  await ctx.writeRule({
    name: 'profile changes',
    ruling: 'ask',
    effects: ['agents.edit', 'agents.retire'],
  });

  const note = await writeTestNote(
    nixie,
    { title: 'Plant labels', body: 'Use a waterproof pen.' },
    agent.actor,
  );

  invariant(note.kind === 'done');

  const pending = await nixie.host
    .capability(agent.actor, ['notebook.forget'])
    .act('notebook.forget', { noteID: note.value.noteID, version: 1 });

  invariant(pending.kind === 'asked');

  const edit = await nixie.host
    .capability(nixie.actors.assistant, ['agents.edit'])
    .act('agents.edit', { agentID: agent.agentID, name: 'Clover' });

  invariant(edit.kind === 'asked');

  const listed = await ctx.listAgents();

  const ownerPreview = listed.find((candidate) => candidate.agentID === agent.agentID);

  expect(ownerPreview?.pendingApprovals).toStrictEqual([
    { operation: 'notebook.forget', shortID: pending.shortID },
    { operation: 'agents.edit', shortID: edit.shortID },
  ]);

  const retirement = await nixie.host
    .capability(nixie.actors.assistant, ['agents.retire'])
    .act('agents.retire', { agentID: agent.agentID });

  invariant(retirement.kind === 'asked');

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done');

  const card = questions.value.find((question) => question.operation === 'agents.retire');

  invariant(card?.description.kind === 'drawn');

  const answer = await nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  const remaining = await nixie.you.act('kernel.questions', { state: 'open' });
  const reminders = await nixie.you.act('reminders.list', {});
  const schedules = await nixie.you.act('conversation.list-schedules', {});

  invariant(remaining.kind === 'done');
  invariant(reminders.kind === 'done' && schedules.kind === 'done');

  expect({
    answer: answer.kind,
    fields: card.description.value.fields,
    remaining: remaining.value,
    reminders: reminders.value.reminders.map((item) => item.reminderID),
    schedules: schedules.value.items.map((item) => [item.scheduleID, item.state]),
  }).toStrictEqual({
    answer: 'done',
    fields: [
      { label: 'Approval to withdraw', value: `notebook.forget (${pending.shortID})` },
      { label: 'Approval to withdraw', value: `agents.edit (${edit.shortID})` },
      { label: 'Scheduled thread to cancel', value: 'Inspect the latch.' },
    ],
    remaining: [],
    reminders: [reminder.value.reminderID],
    schedules: [[schedule.value.scheduleID, 'cancelled']],
  });
});

test('it previews and withdraws a request to retire the same target', async () => {
  const ctx = await setupTest();
  const target = await ctx.createAgent({ tools: [] });

  const nixie = ctx.readRunning().nixie;

  await ctx.writeRule({
    name: 'review retirement',
    ruling: 'ask',
    effects: ['agents.retire'],
    agents: [await readAgentID(nixie)],
  });

  const pending = await nixie.host
    .capability(nixie.actors.assistant, ['agents.retire'])
    .act('agents.retire', { agentID: target.agentID });

  invariant(pending.kind === 'asked');

  const listed = await ctx.listAgents();

  const preview = listed.find((agent) => agent.agentID === target.agentID);

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done');

  const [card] = open.value;

  const retired = await nixie.you.act('agents.retire', { agentID: target.agentID });
  const remaining = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(retired.kind === 'done' && remaining.kind === 'done');
  invariant(card?.description.kind === 'drawn');

  expect({
    preview: preview?.pendingApprovals,
    cardFields: card.description.value.fields,
    remaining: remaining.value,
  }).toStrictEqual({
    preview: [{ operation: 'agents.retire', shortID: pending.shortID }],
    cardFields: [],
    remaining: [],
  });
});

test('it keeps an agent the grant of its memory tools when you turn memory off', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['memory_recall'], memory: true });

  const nixie = ctx.readRunning().nixie;
  const capability = nixie.host.capability(agent.actor, ['memory.recall']);

  const edited = await nixie.you.act('agents.edit', { agentID: agent.agentID, memory: false });

  invariant(edited.kind === 'done');

  const old = await capability.act('memory.recall', { query: 'Wallpaper samples' });
  const listed = await ctx.listAgents();

  expect({
    old: old.kind,
    tools: listed.find((one) => one.agentID === agent.agentID)?.tools,
  }).toStrictEqual({ old: 'done', tools: ['memory_recall'] });
});

test('it knows each agent and its actor again at the next start', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent({ tools: ['reminders_set'] });
  const destination = await ctx.openReminderThread(agent.agentID);

  await stopTestNixie(ctx.readRunning().nixie);

  await ctx.start();

  const set = await ctx.setReminder(agent.actor, destination);

  expect(set.kind).toBe('done');
});

test('it lets an agent with memory off use its memory tools on its own memories and the system ones', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;
  const thread = { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] };
  const fact = { topic: 'Home', subject: 'owner' } as const;

  const sources = {
    sourceIDs: [{ type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID }],
  };

  const original = nixie.host.capability(nixie.actors.assistant, ['memory.remember'], thread);

  const shared = await original.act('memory.remember', {
    ...fact,
    ...sources,
    text: 'The greenhouse key hangs by the back door',
    gist: 'greenhouse key',
    isSystem: true,
  });

  const kept = await original.act('memory.remember', {
    ...fact,
    ...sources,
    text: 'The greenhouse heater is new',
    gist: 'greenhouse heater',
  });

  invariant(shared.kind === 'done' && kept.kind === 'done', 'the original agent saved both');

  const second = await ctx.createAgent({
    tools: ['memory_remember', 'memory_recall', 'memory_edit', 'memory_retire'],
    memory: false,
  });

  const agent = nixie.host.capability(
    second.actor,
    ['memory.remember', 'memory.recall', 'memory.edit', 'memory.retire'],
    thread,
  );

  const own = await agent.act('memory.remember', {
    ...fact,
    ...sources,
    text: 'The greenhouse vent sticks',
    gist: 'greenhouse vent',
  });

  invariant(own.kind === 'done', () => JSON.stringify(own));

  const recalled = await agent.act('memory.recall', {
    itemIDs: [shared.value.itemID, own.value.itemID, kept.value.itemID],
  });

  const edited = await agent.act('memory.edit', {
    itemID: shared.value.itemID,
    version: 1,
    text: 'The greenhouse key hangs by the front door',
  });

  const retired = await agent.act('memory.retire', { itemID: own.value.itemID, version: 1 });

  expect({ recalled, edited, retired }).toMatchObject({
    recalled: {
      value: {
        items: [{ itemID: shared.value.itemID }, { itemID: own.value.itemID }],
        missing: [kept.value.itemID],
      },
    },
    edited: { kind: 'done' },
    retired: { kind: 'done' },
  });
});

test('it takes memory tools for an agent with memory off when you create, edit and clone it', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const created = await nixie.you.act('agents.create', {
    name: 'Juniper',
    memory: false,
    tools: ['memory_recall'],
  });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const edited = await nixie.you.act('agents.edit', {
    agentID: created.value.agentID,
    memory: false,
    tools: ['memory_recall', 'memory_edit'],
  });

  const cloned = await nixie.you.act('agents.clone', {
    agentID: created.value.agentID,
    name: 'Rush',
  });

  const [, ...added] = await ctx.listAgents();

  expect({
    edited: edited.kind,
    cloned: cloned.kind,
    added: added.map((agent) => ({ memory: agent.memory, tools: agent.tools?.toSorted() })),
  }).toStrictEqual({
    edited: 'done',
    cloned: 'done',
    added: [
      { memory: false, tools: ['memory_edit', 'memory_recall'] },
      { memory: false, tools: ['memory_edit', 'memory_recall'] },
    ],
  });
});

test('it gives the original agent the notes and moments saved without a mark, retired too', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const posted = await nixie.you.act('conversation.post', { text: 'Water the beds at dusk' });

  invariant(posted.kind === 'done');

  const reach = ['notebook.write', 'notebook.read', 'moments.keep', 'moments.read'] as const;
  const thread = { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] };
  const original = nixie.host.capability(nixie.actors.assistant, [...reach], thread);
  const said = { type: 'threads.message', id: posted.value.messageID } as const;

  const written = await original.act('notebook.write', { title: 'Beds', body: 'Water.' });
  const kept = await original.act('moments.keep', { first: said, last: said, title: 'Beds' });

  invariant(written.kind === 'done', () => JSON.stringify(written));
  invariant(kept.kind === 'done', () => JSON.stringify(kept));

  const noteID = written.value.noteID;
  const momentID = kept.value.momentID;

  await original.act('notebook.read', { noteID });

  const second = await ctx.createAgent({ tools: ['notebook_read', 'moments_read'] });

  const retiring = nixie.host.capability(
    nixie.actors.assistant,
    ['notebook.retire', 'moments.retire'],
    thread,
  );

  const noteRetired = await retiring.act('notebook.retire', { noteID });

  invariant(noteRetired.kind === 'done', () => JSON.stringify(noteRetired));

  await retiring.act('moments.retire', { momentID, version: 1 });

  const other = nixie.host.capability(second.actor, [...reach]);

  const listed = await ctx.listAgents();

  const agentID = listed.find((agent) => agent.isOriginal)?.agentID;

  expect({
    seen: [
      await other.act('notebook.read', { noteID }),
      await other.act('moments.read', { momentID }),
    ],
    kept: [
      await original.act('notebook.read', { noteID }),
      await original.act('moments.read', { momentID }),
    ],
  }).toMatchObject({
    seen: [
      { kind: 'refused', refusal: { kind: 'not-found' } },
      { kind: 'refused', refusal: { kind: 'not-found' } },
    ],
    kept: [
      { kind: 'done', value: { agentID, isSystem: false, isRetired: true } },
      { kind: 'done', value: { agentID, isSystem: false, state: 'retired' } },
    ],
  });
});

test('it gives the original agent what you saved before agents had their own, retired too', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;
  const yours = nixie.host.capability(nixie.actors.owner, ['memory.remember']);

  const remembered = await yours.act('memory.remember', {
    text: 'The shed key hangs by the door.',
    gist: 'where the shed key is',
    topic: 'Home',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  invariant(remembered.kind === 'done', () => JSON.stringify(remembered));

  const itemID = remembered.value.itemID;

  await nixie.you.act('memory.retire', { itemID, version: 1 });

  const second = await ctx.createAgent({ tools: ['memory_recall'], memory: true });

  const input = { itemIDs: [itemID], includeRetired: true };

  const seen = await nixie.host
    .capability(second.actor, ['memory.recall'])
    .act('memory.recall', input);

  const original = await nixie.host
    .capability(nixie.actors.assistant, ['memory.recall'])
    .act('memory.recall', input);

  const listed = await ctx.listAgents();

  expect({ seen, original }).toMatchObject({
    seen: { value: { items: [], missing: [itemID] } },
    original: {
      value: {
        items: [
          { itemID, isSystem: false, agentID: listed.find((agent) => agent.isOriginal)?.agentID },
        ],
      },
    },
  });
});

test("it refuses to forget another agent's system memory without asking you first", async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;
  const thread = { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] };

  const remembered = await nixie.host
    .capability(nixie.actors.assistant, ['memory.remember'], thread)
    .act('memory.remember', {
      text: 'The greenhouse key hangs by the back door',
      gist: 'greenhouse key',
      topic: 'Home',
      subject: 'owner',
      sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
      isSystem: true,
    });

  invariant(remembered.kind === 'done', () => JSON.stringify(remembered));

  const second = await ctx.createAgent({ tools: ['memory_forget'] });

  const forgotten = await nixie.host
    .capability(second.actor, ['memory.forget'], thread)
    .act('memory.forget', {
      items: [{ itemID: remembered.value.itemID, version: 1, state: 'active' }],
    });

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  expect({ forgotten, open }).toMatchObject({
    forgotten: { kind: 'refused', refusal: { kind: 'not-own' } },
    open: { kind: 'done', value: [] },
  });
});

test('it names each memory on the card that asks you before an agent forgets it', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['memory.remember', 'memory.forget'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const remembered = await assistant.act('memory.remember', {
    text: 'The greenhouse key hangs by the back door',
    gist: 'greenhouse key',
    topic: 'Home',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  invariant(remembered.kind === 'done', () => JSON.stringify(remembered));

  await assistant.act('memory.forget', {
    items: [{ itemID: remembered.value.itemID, version: 1, state: 'active' }],
  });

  const open = await nixie.you.act('kernel.questions', { state: 'open' });

  expect(open).toMatchObject({
    kind: 'done',
    value: [
      {
        description: {
          value: {
            fields: [{ label: 'Memory', value: `${remembered.value.shortID}: greenhouse key` }],
          },
        },
      },
    ],
  });
});

test('it lets you read, mark and forget what a retired agent saved', async () => {
  const ctx = await setupTest();

  const nixie = ctx.readRunning().nixie;

  const second = await ctx.createAgent({ tools: ['memory_remember'], memory: true });

  const remembered = await nixie.host
    .capability(second.actor, ['memory.remember'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('memory.remember', {
      text: 'The roses need shade.',
      gist: 'where the roses go',
      topic: 'Garden',
      subject: 'owner',
      sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    });

  invariant(remembered.kind === 'done', () => JSON.stringify(remembered));

  const listed = await ctx.listAgents();

  const itemID = remembered.value.itemID;

  await nixie.you.act('agents.retire', { agentID: second.agentID });

  const read = await nixie.you.act('memory.recall', { itemIDs: [itemID] });

  const marked = await nixie.you.act('memory.mark-system', {
    items: [{ itemID, version: 1 }],
    isSystem: true,
  });

  const forgotten = await nixie.you.act('memory.forget', {
    items: [{ itemID, version: 1, state: 'active' }],
  });

  expect({ listed: listed.length, read, marked, forgotten }).toMatchObject({
    listed: 2,
    read: { value: { items: [{ itemID, agentID: second.agentID }] } },
    marked: { kind: 'done' },
    forgotten: { kind: 'done' },
  });
});

test.each(['notebook', 'moments'] as const)(
  'it asks you before an agent marks a %s item system, when your rules ask before an edit',
  async (feature) => {
    const ctx = await setupTest();

    const nixie = ctx.readRunning().nixie;

    const posted = await nixie.you.act('conversation.post', { text: 'Water the beds at dusk' });

    invariant(posted.kind === 'done');

    await nixie.you.act('rules.change', {
      kind: 'write',
      body: { name: 'ask before an edit', ruling: 'ask', effects: [`${feature}.edit`] },
    });

    const assistant = nixie.host.capability(
      nixie.actors.assistant,
      ['notebook.write', 'notebook.mark-system', 'moments.keep', 'moments.mark-system'],
      { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
    );

    const said = { type: 'threads.message', id: posted.value.messageID } as const;

    const marks = {
      notebook: async () => {
        const written = await assistant.act('notebook.write', { title: 'Beds', body: 'Water.' });

        invariant(written.kind === 'done', () => JSON.stringify(written));

        return assistant.act('notebook.mark-system', {
          items: [{ noteID: written.value.noteID, version: 1 }],
          isSystem: true,
        });
      },
      moments: async () => {
        const kept = await assistant.act('moments.keep', {
          first: said,
          last: said,
          title: 'Beds',
        });

        invariant(kept.kind === 'done', () => JSON.stringify(kept));

        return assistant.act('moments.mark-system', {
          items: [{ momentID: kept.value.momentID, version: 1 }],
          isSystem: true,
        });
      },
    };

    const marked = await marks[feature]();

    expect(marked.kind).toBe('asked');
  },
);
