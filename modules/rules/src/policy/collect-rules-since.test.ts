import { expect, test } from 'bun:test';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { startDeskHost } from '../test-utils/start-desk-host.ts';
import type { RuledPlace } from '../types.ts';
import { collectRulesSince } from './collect-rules-since.ts';

test('it counts a rule restored after the answer', () => {
  const restored = buildMockStoredRule({ name: 'no notes', ruling: 'deny' }, { changedSeq: 3 });
  const counted = collectRulesSince([restored], buildMockRuledAction(), 2);

  expect(counted).toStrictEqual([restored]);
});

test('it leaves out a rule that last changed before the answer', () => {
  const older = buildMockStoredRule({ name: 'no notes', ruling: 'deny' }, { changedSeq: 1 });
  const counted = collectRulesSince([older], buildMockRuledAction(), 2);

  expect(counted).toStrictEqual([]);
});

test('it keeps every rule when no answer is given', () => {
  const older = buildMockStoredRule({ name: 'no notes', ruling: 'deny' });

  expect(collectRulesSince([older], buildMockRuledAction(), null)).toStrictEqual([older]);
});

test.each([
  ["counts a deny whose exception names a list that couldn't be read", null, 1],
  ['leaves out a deny whose exception names a list that the place joined since', 30, 0],
])('it %s', (_title, sinceSeq, count) => {
  const rule = buildMockStoredRule(
    {
      name: 'only known places',
      ruling: 'deny',
      except: [{ impact: { destinations: [{ kind: 'host', in: ['@known'] }] } }],
    },
    { changedSeq: 5 },
  );

  const base = buildMockRuledAction();
  const place = { kind: 'host', id: 'shop.example', lists: [{ name: '@known', sinceSeq }] };
  const action = { ...base, impact: { ...base.impact, contacts: [place] } };

  expect(collectRulesSince([rule], action, 20)).toHaveLength(count);
});

interface JoinedRow {
  readonly title: string;
  readonly place: RuledPlace;
  readonly count: number;
}

test.each<JoinedRow>([
  {
    title: 'counts a rule whose list the place joined since',
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@blocked', sinceSeq: 30 }] },
    count: 1,
  },
  {
    title: 'leaves out a rule whose list held the place before',
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@blocked', sinceSeq: 10 }] },
    count: 0,
  },
  {
    title: "counts a rule whose list couldn't be read",
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@blocked', sinceSeq: null }] },
    count: 1,
  },
  {
    title: 'leaves out a rule when the place joined another list',
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@known', sinceSeq: 30 }] },
    count: 0,
  },
  {
    title: 'leaves out a rule that names the place itself, on a list it joined since',
    place: { kind: 'host', id: 'ads.example', lists: [{ name: '@known', sinceSeq: 30 }] },
    count: 0,
  },
  {
    title: 'counts a rule whose list the host of a contact on another port joined since',
    place: {
      kind: 'origin',
      id: 'https://shop.example:8443',
      lists: [],
      hostLists: [{ name: '@blocked', sinceSeq: 30 }],
    },
    count: 1,
  },
])('it $title', (row) => {
  const rule = buildMockStoredRule(
    {
      name: 'never blocked',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'host', in: ['@blocked', 'ads.example'] }] },
    },
    { changedSeq: 5 },
  );

  const base = buildMockRuledAction();
  const action = { ...base, impact: { ...base.impact, contacts: [row.place] } };

  expect(collectRulesSince([rule], action, 20)).toHaveLength(row.count);
});

test('it stops a later attempt under a deny you wrote after approving, though the clock was set back', async () => {
  const desk = await startDeskHost();
  const account = await desk.addAccount();

  desk.outage.failures = 1;

  await desk.answerMail(account, 'robin@shop.example');
  await desk.testHost.runWorker('kernel.due');

  desk.clock.setBack(60 * 60 * 1000);

  await desk.writeRule({ name: 'no mail', ruling: 'deny', effects: ['desk.mail'] });

  desk.clock.advance(2 * 60 * 60 * 1000);

  await desk.testHost.runWorker('kernel.due');

  expect(desk.tried).toStrictEqual(['robin@shop.example']);
});

test('it counts an approval that a pause held from when you gave it, for each later attempt', async () => {
  const desk = await startDeskHost();
  const account = await desk.addAccount();

  desk.outage.failures = 2;

  const asked = await desk.assistant.act('desk.mail', { from: account, to: 'robin@shop.example' });

  await desk.you.act('kernel.pause', {});
  await desk.writeRule({ name: 'no mail', ruling: 'deny', effects: ['desk.mail'] });
  await desk.answer(asked, 'approve');
  await desk.you.act('kernel.resume', {});
  await desk.testHost.runWorker('kernel.due');
  await desk.testHost.runWorker('kernel.due');

  desk.clock.advance(61_000);

  await desk.testHost.runWorker('kernel.due');
  await desk.writeRule({ name: 'no post', ruling: 'deny', effects: ['desk.mail'] });

  desk.clock.advance(60 * 60 * 1000);

  await desk.testHost.runWorker('kernel.due');

  expect(desk.tried).toStrictEqual(['robin@shop.example', 'robin@shop.example']);
});

test('it lets a later attempt go past a deny you wrote before approving, though the clock was set back', async () => {
  const desk = await startDeskHost();
  const account = await desk.addAccount();

  desk.outage.failures = 1;

  const asked = await desk.assistant.act('desk.mail', { from: account, to: 'robin@shop.example' });

  await desk.writeRule({ name: 'no mail', ruling: 'deny', effects: ['desk.mail'] });

  desk.clock.setBack(60 * 60 * 1000);

  await desk.answer(asked, 'approve');
  await desk.testHost.runWorker('kernel.due');

  desk.clock.advance(2 * 60 * 60 * 1000);

  await desk.testHost.runWorker('kernel.due');

  expect(desk.tried).toStrictEqual(['robin@shop.example', 'robin@shop.example']);
});

test('it refuses an approval held in a pause under a deny you wrote after it, and opens the card again', async () => {
  const desk = await startDeskHost();
  const asked = await desk.assistant.act('desk.run', { command: 'prune the ferns' });

  await desk.you.act('kernel.pause', {});
  await desk.answer(asked, 'approve');

  desk.clock.setBack(60 * 60 * 1000);

  await desk.writeRule({ name: 'no commands', ruling: 'deny', effects: ['desk.run'] });
  await desk.you.act('kernel.resume', {});
  await desk.testHost.runWorker('kernel.due');

  const cards = await desk.readCards();

  expect({ open: cards.map((card) => card.operation), ran: desk.ran }).toStrictEqual({
    open: ['desk.run'],
    ran: [],
  });
});

test('it runs an approval held in a pause past a deny you wrote before it', async () => {
  const desk = await startDeskHost();
  const asked = await desk.assistant.act('desk.run', { command: 'prune the ferns' });

  await desk.you.act('kernel.pause', {});
  await desk.writeRule({ name: 'no commands', ruling: 'deny', effects: ['desk.run'] });
  await desk.answer(asked, 'approve');
  await desk.you.act('kernel.resume', {});
  await desk.testHost.runWorker('kernel.due');

  expect(desk.ran).toStrictEqual(['prune the ferns']);
});
