import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildMockCallerSource } from '../test-utils/build-mock-caller-source.ts';
import { startDeskHost } from '../test-utils/start-desk-host.ts';

// A desk host whose assistant can stop being a registered agent, which leaves each saved rule that
// names it with an actor that nothing knows.
async function setupTest() {
  const source = buildMockCallerSource();
  const listed = { isEmpty: false };

  const desk = await startDeskHost({
    callers: {
      ...source,
      listAgents: (wired) => (listed.isEmpty ? Promise.resolve([]) : source.listAgents(wired)),
    },
  });

  return {
    desk,
    forgetAgents: () => {
      listed.isEmpty = true;
    },
    readRule: async () => {
      const rules = await desk.you.act('rules.list', {});

      invariant(rules.kind === 'done', 'you can list the rules');

      const [rule] = rules.value;

      invariant(rule?.body, 'the rule is listed');

      return { ...rule, body: rule.body };
    },
  };
}

test('it shows a saved actor that nothing knows as unknown, and says that it matches no action', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'no runs', ruling: 'deny', agents: ['agent-aster'] });

  ctx.forgetAgents();

  const rule = await ctx.readRule();

  expect({ system: rule.body.system, words: rule.words?.words, issues: rule.issues }).toStrictEqual(
    {
      system: ['unknown/assistant'],
      words: '**Deny** any action when the agent is the unknown ID `assistant`.',
      issues: [
        'it names the unknown ID assistant, which no agent or other caller has, so it matches no action',
      ],
    },
  );
});

test('it refuses a worker that no installed feature has', async () => {
  const ctx = await setupTest();

  const written = await ctx.desk.you.act('rules.change', {
    kind: 'write',
    body: { name: 'no watering', ruling: 'deny', system: ['system/desc'] },
  });

  expect(written).toMatchObject({
    kind: 'refused',
    refusal: { code: 'unknown_caller', unknownIDs: ['system/desc'] },
  });
});

test("it takes an installed feature's worker", async () => {
  const ctx = await setupTest();

  const written = await ctx.desk.you.act('rules.change', {
    kind: 'write',
    body: { name: 'no watering', ruling: 'deny', system: ['system/desk'] },
  });

  expect(written).toMatchObject({ kind: 'done' });
});

test('it takes an edit that only reorders the callers as no change', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'no runs', ruling: 'deny', system: ['host', 'system/desk'] });

  const rule = await ctx.readRule();

  const edited = await ctx.desk.you.act('rules.change', {
    kind: 'edit',
    rule: rule.rule,
    base: rule.version,
    body: { ...rule.body, system: ['system/desk', 'host'] },
  });

  expect(edited).toMatchObject({ kind: 'refused', refusal: { code: 'unchanged' } });
});

test('it refuses to save a listed body that holds an unknown actor', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'no runs', ruling: 'deny', agents: ['agent-aster'] });

  ctx.forgetAgents();

  const rule = await ctx.readRule();

  const edited = await ctx.desk.you.act('rules.change', {
    kind: 'edit',
    rule: rule.rule,
    base: rule.version,
    body: { ...rule.body, name: 'still no runs' },
  });

  expect(edited).toMatchObject({
    kind: 'refused',
    refusal: {
      code: 'unknown_caller',
      message: 'unknown/assistant matches no action. Take it out of system.',
    },
  });
});
