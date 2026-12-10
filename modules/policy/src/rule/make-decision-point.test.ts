import { expect, test } from 'bun:test';
import { buildPlaceRules } from '../place/build-place-rules';
import { toMark } from '../place/read-places';
import { fixtureCalls } from '../test-utils/fixture-calls';
import { fixtureOutcomes } from '../test-utils/fixture-outcomes';
import { fixturePlaces } from '../test-utils/fixture-places';
import { readStarterRules } from '../test-utils/read-starter-rules';
import { makeDecisionPoint } from './make-decision-point';

function setupTest() {
  const placeRules = buildPlaceRules(
    fixturePlaces.map((place) => ({ key: place.key, level: place.level })),
  ).map((built) => ({ id: built.id, revision: 1, rule: { id: built.id, ...built.rule } }));

  const rules = [...readStarterRules(), ...placeRules];

  return {
    decide: (title: string) => {
      const call = fixtureCalls.find((candidate) => candidate.title === title);

      if (call === undefined) {
        throw new Error(`no fixture call is titled ${title}`);
      }

      const decide = makeDecisionPoint({
        findDeclaration: () => ({
          effects: call.effects,
          destinations: ['to'],
          amount: null,
          content: [],
          results: {},
        }),
        readInputs: () =>
          Promise.resolve({
            rules,
            places: fixturePlaces.map((place) => ({
              placeID: place.id,
              shortID: place.id,
              key: place.key,
              mark: toMark(place.level),
              name: null,
            })),
            tools: new Map(),
          }),
        readTaskDestinations: () => Promise.resolve(call.task?.destinations ?? []),
      });

      return decide({
        tool: call.tool,
        toolList: [call.tool],
        context: call.task === undefined ? 'conversation' : 'task',
        definitionID: call.task?.id ?? null,
        definitionHash: call.task === undefined ? null : 'definition-1',
        args: {},
        destinations: call.destinations.map((value) => ({ value })),
        sources: ['own_data'],
        at: 1_794_550_000_000,
        turnMessageSequence: null,
        onBehalfOf: [],
        snapshot: 'snapshot-1',
      });
    },
  };
}

test.each(fixtureOutcomes)(
  "it decides $title as today's rules do after the upgrade",
  async (row) => {
    const ctx = setupTest();

    const decided = await ctx.decide(row.title);

    expect([
      decided.decision.outcome,
      decided.decision.rule?.id ?? null,
      decided.decision.cause ?? null,
    ]).toStrictEqual([row.after, row.ruleID, row.cause]);
  },
);

// The accepted risks of the design: a reply to a sender you do not know, a narrower place that a
// place-limits rule holds, and a call that reaches both a site and an address that no one rule
// covers. Every other call keeps its outcome.
test('it changes the outcome of only the calls that the accepted risks name', () => {
  const changed = fixtureOutcomes
    .filter((row) => row.before !== row.after)
    .map((row) => [row.title, row.before, row.after]);

  expect(changed).toStrictEqual([
    ['fetch of a narrower read site inside act', 'allow', 'ask'],
    ['post to a narrower read site inside act', 'allow', 'ask'],
    ['post to a narrower known site inside act', 'allow', 'ask'],
    ['reply to a stranger', 'allow', 'ask'],
    ['device call to a site and an address, both at act', 'allow', 'ask'],
  ]);
});

test('it names the rule behind each call that asks after the upgrade where it ran before', () => {
  const named = fixtureOutcomes
    .filter((row) => row.before === 'allow' && row.after === 'ask')
    .map((row) => [row.title, row.ruleID]);

  expect(named).toStrictEqual([
    ['fetch of a narrower read site inside act', 'place-limits'],
    ['post to a narrower read site inside act', 'place-limits'],
    ['post to a narrower known site inside act', 'place-limits'],
    ['reply to a stranger', null],
    ['device call to a site and an address, both at act', null],
  ]);
});
