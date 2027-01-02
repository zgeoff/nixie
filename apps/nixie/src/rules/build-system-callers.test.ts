import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActionResult } from '@heynixie/kernel';
import type { RuleInput } from '@heynixie/rules';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { buildMockActors } from '../start/test-utils/build-mock-actors.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { stopTestNixie } from '../start/test-utils/stop-test-nixie.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { buildSystemCallers } from './build-system-callers.ts';

// A nixie with the assistant and a second agent, Tern.
async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-callers-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC' },
    deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
  });

  invariant(started.kind === 'started', 'the host did not start');

  const nixie = started.nixie;

  stack.defer(() => stopTestNixie(nixie));

  const created = await nixie.you.act('agents.create', { name: 'Tern' });

  invariant(created.kind === 'done', () => `the create ended ${JSON.stringify(created)}`);

  const actors = await nixie.you.act('kernel.actors', {});

  invariant(actors.kind === 'done', 'the actors are listed');

  const tern = actors.value.find((actor) => actor.label === 'Tern');

  invariant(tern !== undefined, 'Tern has an actor');

  const listed = await nixie.you.act('agents.list', {});

  invariant(listed.kind === 'done', 'the agents are listed');

  const readAgent = (isOriginal: boolean) => {
    const found = listed.value.agents.find(
      (agent) => (agent.agentID === listed.value.defaultAgentID) === isOriginal,
    );

    invariant(found?.shortID !== undefined, 'you read the short ID of each agent');

    return { agentID: found.agentID, shortID: found.shortID };
  };

  const listRules = async () => {
    const rules = await nixie.you.act('rules.list', {});

    invariant(rules.kind === 'done', 'the rules are listed');

    return rules.value;
  };

  const writers = { assistant: getTestAgent(nixie), tern, host: nixie.actors.host };

  return {
    nixie,
    assistant: readAgent(true),
    tern: readAgent(false),
    listRules,
    changeRule: (body: unknown) => nixie.you.actByName('rules.change', { kind: 'write', body }),
    writeRule: async (body: RuleInput) => {
      const written = await nixie.you.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', () => `the rule ended ${JSON.stringify(written)}`);

      return written.value;
    },
    writeNote: (who: keyof typeof writers) =>
      nixie.host
        .capability(writers[who], ['notebook.write'])
        .act('notebook.write', { title: 'Seeds', body: 'Sow in rows.' }),
    forgetNote: async (who: keyof typeof writers, title = 'Bulbs') => {
      // an agent forgets only a note that it wrote
      const writer = who === 'tern' ? writers.tern : writers.assistant;

      const note = await nixie.host
        .capability(writer, ['notebook.write'])
        .act('notebook.write', { title, body: 'Deep.' });

      invariant(note.kind === 'done', () => `the note ended ${JSON.stringify(note)}`);

      return () =>
        nixie.host
          .capability(writers[who], ['notebook.forget'])
          .actByName('notebook.forget', { noteID: note.value.noteID, version: 1 });
    },
    approve: async (asked: ActionResult) => {
      invariant(asked.kind === 'asked', `nothing was asked: ${asked.kind}`);

      const cards = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(cards.kind === 'done', 'the cards are read');

      const card = cards.value.find((one) => one.id === asked.questionID);

      invariant(card?.description.kind === 'drawn', 'the card is drawn');

      const answered = await nixie.you.act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
      });

      invariant(answered.kind === 'done', 'the approval stands');

      return card;
    },
  };
}

test('it names the callers that are no agent, each by its actor', () => {
  expect(buildSystemCallers(buildMockActors()).map((caller) => caller.name)).toStrictEqual([
    'host',
    'sign-in',
    'screen',
    'reader',
  ]);
});

test.each(['shortID', 'agentID'] as const)(
  'it binds the assistant by an ask rule that the assistant writes with its %s',
  async (form) => {
    const ctx = await setupTest();

    const asked = await ctx.nixie.host
      .capability(getTestAgent(ctx.nixie), ['rules.change'])
      .act('rules.change', {
        kind: 'write',
        body: {
          name: 'ask before notes',
          ruling: 'ask',
          effects: ['notebook.write'],
          agents: [ctx.assistant[form]],
        },
      });

    await ctx.approve(asked);

    const mine = await ctx.writeNote('assistant');

    expect(mine.kind).toBe('asked');
  },
);

test('it refuses an agent ID that no agent has, and lists the agents', async () => {
  const ctx = await setupTest();
  const refused = await ctx.changeRule({ name: 'no notes', ruling: 'deny', agents: ['agn_9kx3'] });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: {
      code: 'unknown_caller',
      message: `No agent has the ID agn_9kx3. Your agents: "the assistant" (${ctx.assistant.shortID}), Tern (${ctx.tern.shortID}).`,
    },
  });
});

test('it refuses a rule that gives actors', async () => {
  const ctx = await setupTest();

  const refused = await ctx.changeRule({
    name: 'no notes',
    ruling: 'deny',
    actors: [getTestAgent(ctx.nixie).id],
  });

  expect(refused.kind).toBe('invalid');
});

test('it denies the agent that a deny rule names, and no other', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'no notes for Tern',
    ruling: 'deny',
    effects: ['notebook.write'],
    agents: [ctx.tern.shortID],
  });

  const [tern, assistant] = [await ctx.writeNote('tern'), await ctx.writeNote('assistant')];

  expect([tern.kind, assistant.kind]).toStrictEqual(['denied', 'done']);
});

test('it lifts a deny rule off the agent that an except block names', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'notes for the assistant alone',
    ruling: 'deny',
    effects: ['notebook.write'],
    except: [{ agents: [ctx.assistant.shortID] }],
  });

  const [tern, assistant] = [await ctx.writeNote('tern'), await ctx.writeNote('assistant')];

  expect([tern.kind, assistant.kind]).toStrictEqual(['denied', 'done']);
});

test.each(['assistant', 'host'] as const)(
  'it offers a rule on a card for the %s that saves as offered and covers the action',
  async (who) => {
    const ctx = await setupTest();
    const forget = await ctx.forgetNote(who);
    const asked = await forget();

    invariant(asked.kind === 'asked', 'the rules asked');

    const detail = asked.reason?.detail;

    invariant(
      typeof detail === 'object' && detail !== null && 'always' in detail,
      'the card offers a rule',
    );

    const saved = await ctx.nixie.you.actByName('rules.change', {
      kind: 'write',
      body: detail['always'],
    });

    const next = await forget();

    const named = who === 'host' ? { system: ['host'] } : { agents: [ctx.assistant.shortID] };

    expect({ always: detail['always'], saved: saved.kind, next: next.kind }).toStrictEqual({
      always: expect.objectContaining(named),
      saved: 'done',
      next: 'done',
    });
  },
);

test('it keeps a retired agent in a rule, names it as retired, and saves an edit of the listed body', async () => {
  const ctx = await setupTest();

  const written = await ctx.writeRule({
    name: 'no notes for Tern',
    ruling: 'deny',
    agents: [ctx.tern.agentID],
  });

  await ctx.nixie.you.actByName('agents.retire', { agentID: ctx.tern.agentID });

  const listed = await ctx.listRules();

  const rule = listed.find((one) => one.rule === written.rule);

  invariant(rule?.body, 'the rule is listed');

  const edited = await ctx.nixie.you.act('rules.change', {
    kind: 'edit',
    rule: rule.rule,
    base: rule.version,
    body: { ...rule.body, name: 'still no notes for Tern' },
  });

  expect({
    agents: rule.body.agents,
    words: rule.words?.words,
    issues: rule.issues,
    edited: edited.kind,
  }).toStrictEqual({
    agents: [ctx.tern.shortID],
    words: '**Deny** any action when the agent is `Tern` (retired).',
    issues: [],
    edited: 'done',
  });
});

test('it starts a mandate for the agent that its rule names, and lists it by name', async () => {
  const ctx = await setupTest();

  const started = await ctx.nixie.you.act('rules.propose-mandate', {
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.forget'], agents: [ctx.tern.shortID] }],
  });

  const forget = await ctx.forgetNote('tern');
  const forgotten = await forget();
  const standing = await ctx.nixie.you.act('rules.list-standing', {});

  invariant(standing.kind === 'done', 'the mandates are listed');

  expect({
    started: started.kind,
    forgotten: forgotten.kind,
    rules: standing.value.mandates.map((mandate) => mandate.rules),
  }).toStrictEqual({
    started: 'done',
    forgotten: 'done',
    rules: [[{ words: expect.stringContaining('when the agent is `Tern`') }]],
  });
});

test.each([
  ['host', 'devices.revoke-passkey', 'allow'],
  ['sign-in', 'devices.enrol', 'allow'],
  ['screen', 'screens.tap', 'allow'],
  ['reader', 'devices.revoke-passkey', 'ask'],
] as const)('it rules %s running %s on a fresh install as %s', async (askedBy, operation, kind) => {
  const ctx = await setupTest();

  const tested = await ctx.nixie.you.act('rules.test', {
    draft: { body: { name: 'nothing', ruling: 'deny', effects: ['nothing.matches'] } },
    action: {
      operation,
      askedBy,
      input: {},
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  invariant(tested.kind === 'done', () => `the test ended ${JSON.stringify(tested)}`);

  expect(tested.value.current.kind).toBe(kind);
});

test.each([
  ['assistant', 'deny'],
  ['tern', 'allow'],
] as const)(
  'it tests a draft that denies the first agent on an action of %s as %s',
  async (who, kind) => {
    const ctx = await setupTest();

    const tested = await ctx.nixie.you.act('rules.test', {
      draft: {
        body: {
          name: 'no notes',
          ruling: 'deny',
          effects: ['notebook.write'],
          agents: [ctx.assistant.shortID],
        },
      },
      action: {
        operation: 'notebook.write',
        askedBy: ctx[who].shortID,
        input: {},
        impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
      },
    });

    invariant(tested.kind === 'done', () => `the test ended ${JSON.stringify(tested)}`);

    expect(tested.value.draft.kind).toBe(kind);
  },
);

test('it binds the first agent alone by a deny rule that names it', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'no notes',
    ruling: 'deny',
    effects: ['notebook.write'],
    agents: [ctx.assistant.shortID],
  });

  const mine = await ctx.writeNote('assistant');
  const tern = await ctx.writeNote('tern');

  expect([mine.kind, tern.kind]).toStrictEqual(['denied', 'done']);
});

test('it binds every agent by a deny rule that names none', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'no notes', ruling: 'deny', effects: ['notebook.write'] });

  const mine = await ctx.writeNote('assistant');
  const tern = await ctx.writeNote('tern');

  expect([mine.kind, tern.kind]).toStrictEqual(['denied', 'denied']);
});

test('it gives the short ID of each agent to you, and to no agent', async () => {
  const ctx = await setupTest();

  const listed = await ctx.nixie.host
    .capability(getTestAgent(ctx.nixie), ['agents.list'])
    .act('agents.list', {});

  invariant(listed.kind === 'done', 'the assistant lists the agents');

  expect({
    mine: [ctx.assistant.shortID, ctx.tern.shortID],
    theirs: listed.value.agents.map((agent) => agent.shortID),
  }).toStrictEqual({
    mine: [expect.stringMatching(/^agn_/u), expect.stringMatching(/^agn_/u)],
    theirs: [undefined, undefined],
  });
});
