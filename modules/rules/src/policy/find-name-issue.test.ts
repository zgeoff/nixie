import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT } from '../constants.ts';
import { findNameIssue } from './find-name-issue.ts';
import type { ConsentOptions } from './types.ts';

// A shed feature whose operations are shed.open, with an effect of its own, and shed.lock, which is its
// own effect, and whose one type of thing is shed.key.
function setupTest() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { key: { shortIDPrefix: 'key', forget: 'plain' } },
    migrations: [],
  });

  const open = {
    description: 'Opens the shed.',
    input: z.object({}),
    output: z.null(),
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Open the shed', fields: [] }),
    apply: () => done(null),
  };

  const shed = kit.feature({
    operations: {
      'shed.open': kit.operation({ ...open, effects: ['shed.visit'] }),
      'shed.lock': kit.operation(open),
    },
  });

  return {
    findIssue: (consent: Partial<ConsentOptions>) =>
      findNameIssue(
        {
          alwaysAsk: [],
          neverAsk: [],
          leftOutOfOfferedRules: [],
          neverStanding: [],
          tapLevels: 'none',
          widenByRule: [],
          ...consent,
        },
        { features: [shed], services: [] },
      ),
  };
}

test('it finds no issue when each list names what an installed feature has', () => {
  const ctx = setupTest();

  expect(
    ctx.findIssue({
      alwaysAsk: ['shed.visit', 'shed.lock'],
      neverStanding: ['shed.visit'],
      tapLevels: { 'shed.visit': 'every-time', 'shed.open': 'none' },
      neverAsk: ['shed.open'],
      questionLimitByOperationMs: { 'shed.open': 1000 },
      widenByRule: [{ actorID: 'host', operations: ['shed.lock'] }],
      leftOutOfOfferedRules: ['shed.key'],
    }),
  ).toBeNull();
});

test('it finds no issue with a name whose feature is left out', () => {
  const ctx = setupTest();

  expect(
    ctx.findIssue({
      alwaysAsk: ['wallet.pay-twice'],
      tapLevels: { 'wallet.reveal': 'every-time' },
      leftOutOfOfferedRules: ['wallet.card'],
    }),
  ).toBeNull();
});

test.each<{
  readonly list: string;
  readonly consent: Partial<ConsentOptions>;
  readonly name: string;
}>([
  { list: 'alwaysAsk', consent: { alwaysAsk: ['shed.vist'] }, name: 'shed.vist' },
  { list: 'alwaysAsk', consent: { alwaysAsk: ['shed.open'] }, name: 'shed.open' },
  { list: 'alwaysAsk', consent: { alwaysAsk: ['shed.Visit'] }, name: 'shed.Visit' },
  { list: 'neverStanding', consent: { neverStanding: ['shed.vist'] }, name: 'shed.vist' },
  { list: 'tapLevels', consent: { tapLevels: { 'shed.opne': 'every-time' } }, name: 'shed.opne' },
  { list: 'neverAsk', consent: { neverAsk: ['shed.visit'] }, name: 'shed.visit' },
  {
    list: 'questionLimitByOperationMs',
    consent: { questionLimitByOperationMs: { 'shed.opne': 1000 } },
    name: 'shed.opne',
  },
  {
    list: 'widenByRule',
    consent: { widenByRule: [{ actorID: 'host', operations: ['shed.opne'] }] },
    name: 'shed.opne',
  },
  {
    list: 'leftOutOfOfferedRules',
    consent: { leftOutOfOfferedRules: ['shed.keys'] },
    name: 'shed.keys',
  },
])('it names $name in $list, which its installed feature does not have', (row) => {
  const ctx = setupTest();

  expect(ctx.findIssue(row.consent)).toBe(`${row.list} names ${row.name}, which shed doesn't have`);
});

test.each(['Shed.visit', ' shed.visit', 'shed.visit '] as const)(
  'it refuses %j, whose feature is written in a way that no feature is',
  (name) => {
    const ctx = setupTest();

    expect(ctx.findIssue({ alwaysAsk: [name] })).toBe(
      `alwaysAsk names ${name}, which isn't a feature, a dot and a name`,
    );
  },
);

test('it names every wrong name in one sentence', () => {
  const ctx = setupTest();

  expect(
    ctx.findIssue({ alwaysAsk: ['shed.vist'], tapLevels: { 'shed.opne': 'every-time' } }),
  ).toBe(
    "alwaysAsk names shed.vist, which shed doesn't have; tapLevels names shed.opne, which shed doesn't have",
  );
});
