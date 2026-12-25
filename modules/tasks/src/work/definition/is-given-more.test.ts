import { expect, test } from 'bun:test';
import type { WholeDefinition } from '../state/stored-definition.ts';
import { buildMockWholeDefinition } from '../test-utils/build-mock-whole-definition.ts';
import { isGivenMore } from './is-given-more.ts';

function setupTest() {
  const facts = {
    tools: ['shed.dig', 'shed.sow', 'diary.find', 'tasks.create'].map((operation) => ({
      name: operation,
      operation,
      broughtBy: null,
      canRun: true,
    })),
    settingTools: {
      memoryReads: ['diary.find'],
      memoryWrites: [],
      skillReads: [],
      starterReads: [],
    },
    collectWiderPlaces: (asked: readonly string[], had: readonly string[]) =>
      asked.filter((place) => !had.includes(place)),
  };

  const isListMore = (...lists: readonly [readonly string[] | null, readonly string[] | null]) => {
    const [had, has] = lists.map((names) =>
      buildMockWholeDefinition({
        actions: names?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
      }),
    );

    return had !== undefined && has !== undefined && isGivenMore(had, has, facts);
  };

  return { facts, isListMore };
}

test.each<[string, readonly string[] | null, readonly string[] | null, boolean]>([
  ['another tool', ['shed.dig'], ['shed.dig', 'shed.sow'], true],
  ['fewer tools', ['shed.dig', 'shed.sow'], ['shed.dig'], false],
  ['every tool in place of a list', ['shed.dig'], null, true],
  ['a list in place of every tool', null, ['shed.sow'], false],
  ['a tool that every tool leaves out', null, ['tasks.create'], true],
])('it reads whether %s gives a task more', (_title, before, after, isMore) => {
  const ctx = setupTest();

  expect(ctx.isListMore(before, after)).toBe(isMore);
});

test.each<[string, Partial<WholeDefinition>, Partial<WholeDefinition>, boolean]>([
  ['a tool that is away', {}, { actions: [{ name: 'pond.fill', source: 'server' }] }, true],
  ['another trigger', {}, { actions: [{ name: 'mail.arrived', source: 'trigger' }] }, false],
  ['the memory', {}, { context: { persona: true, memory: true } }, true],
  ['another place', { places: [] }, { places: ['host seeds.example'] }, true],
  ['a place less', { places: ['host seeds.example'] }, { places: [] }, false],
  ['a higher limit', {}, { limits: { turns: 90, dollars: 90 } }, false],
  ['another account', {}, { accounts: [{ type: 'mail.account', id: 'quay' }] }, false],
])('it reads whether %s gives a task with a list more', (_title, before, after, isMore) => {
  const ctx = setupTest();
  const listed = { actions: [{ name: 'shed.dig', source: 'nixie' as const }] };
  const had = buildMockWholeDefinition({ ...listed, ...before });

  const has = buildMockWholeDefinition({
    ...listed,
    ...after,
    actions: [...listed.actions, ...(after.actions ?? [])],
  });

  expect(isGivenMore(had, has, ctx.facts)).toBe(isMore);
});
