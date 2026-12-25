import { expect, test } from 'bun:test';
import type { RuleBody } from '../types.ts';
import { pickTakenBack } from './pick-taken-back.ts';

test.each([
  { does: 'retires a rule the card added', isUnchanged: true, kind: 'retire' as const },
  { does: 'leaves an added rule that changed since', isUnchanged: false, kind: 'leave' as const },
])('it $does', (row) => {
  const picked = pickTakenBack({
    change: 'added',
    blocks: 0,
    granted: { name: 'sow in the task', ruling: 'allow' },
    current: { name: 'sow in the task', ruling: 'allow' },
    isUnchanged: row.isUnchanged,
    isTaskOver: true,
  });

  expect(picked).toStrictEqual({ kind: row.kind });
});

test("it takes only the card's block out of the user's rule, and keeps what was edited since", () => {
  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: {
      name: 'ask in runs',
      ruling: 'ask',
      except: [{ actors: ['host'] }, { cause: ['tasks.run'], effects: ['garden.sow'] }],
    },
    current: {
      name: 'ask in every run',
      ruling: 'ask',
      effects: ['garden.*'],
      except: [
        { cause: ['tasks.run'], effects: ['garden.sow'] },
        { actors: ['host'] },
        { actors: ['guest'] },
      ],
    },
    isUnchanged: false,
    isTaskOver: true,
  });

  expect(picked).toStrictEqual({
    kind: 'edit',
    leavesSome: false,
    body: {
      name: 'ask in every run',
      ruling: 'ask',
      effects: ['garden.*'],
      except: [{ actors: ['host'] }, { actors: ['guest'] }],
    },
  });
});

test('it takes back each block the card added, and one that you wrote the same way stays', () => {
  const own = { effects: ['garden.sow'] };
  const mail = { effects: ['garden.sow'], impact: { destinations: [{ kind: 'address' }] } };

  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 2,
    granted: { name: 'ask', ruling: 'ask', except: [own, own, mail] },
    current: { name: 'ask', ruling: 'ask', except: [own, own, mail] },
    isUnchanged: true,
    isTaskOver: false,
  });

  expect(picked).toStrictEqual({
    kind: 'edit',
    leavesSome: false,
    body: { name: 'ask', ruling: 'ask', except: [own] },
  });
});

test("it takes the card's block out of a rule that you changed to an allow, which stays one", () => {
  const block = {
    effects: ['garden.sow'],
    cause: ['tasks.run'],
    subjects: [{ type: 'tasks.task', id: 'tidy' }],
  };

  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: { name: 'ask', ruling: 'ask', except: [block] },
    current: { name: 'ask', ruling: 'allow', except: [block] },
    isUnchanged: false,
    isTaskOver: true,
  });

  expect(picked).toStrictEqual({
    kind: 'edit',
    leavesSome: false,
    body: { name: 'ask', ruling: 'allow' },
  });
});

test("it leaves no empty list of blocks on the user's rule", () => {
  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: { name: 'ask', ruling: 'ask', except: [{ cause: ['tasks.run'] }] },
    current: { name: 'ask', ruling: 'ask', except: [{ cause: ['tasks.run'] }] },
    isUnchanged: true,
    isTaskOver: true,
  });

  expect(picked).toStrictEqual({
    kind: 'edit',
    leavesSome: false,
    body: { name: 'ask', ruling: 'ask' },
  });
});

test('it leaves an allow alone while the task goes on, since the allow would then cover it', () => {
  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: { name: 'ask', ruling: 'ask', except: [{ cause: ['tasks.run'] }] },
    current: { name: 'ask', ruling: 'allow', except: [{ cause: ['tasks.run'] }] },
    isUnchanged: false,
    isTaskOver: false,
  });

  expect(picked).toStrictEqual({ kind: 'leave' });
});

test.each([
  [
    'nothing to take once the user took the block out',
    { name: 'ask', ruling: 'ask' as const, except: [{ actors: ['host'] }] },
    'gone' as const,
  ],
  ['the rule alone when it no longer reads', null, 'leave' as const],
])('it finds %s', (_title, current, kind) => {
  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: { name: 'ask', ruling: 'ask', except: [{ cause: ['tasks.run'] }] },
    current,
    isUnchanged: false,
    isTaskOver: true,
  });

  expect(picked).toStrictEqual({ kind });
});

test('it says that some of the card stays when you changed one of its two exceptions', () => {
  const subjects = [{ type: 'tasks.task', id: 'tidy' }];
  const inside = { effects: ['garden.sow'], subjects };
  const mail = { effects: ['garden.write-to'], subjects };

  const changed = {
    effects: ['garden.write-to'],
    subjects: [...subjects, { type: 'tasks.task', id: 'prune' }],
  };

  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 2,
    granted: { name: 'ask', ruling: 'ask', except: [inside, mail] },
    current: { name: 'ask', ruling: 'ask', except: [inside, changed] },
    isUnchanged: false,
    isTaskOver: false,
  });

  expect(picked).toStrictEqual({
    kind: 'edit',
    leavesSome: true,
    body: { name: 'ask', ruling: 'ask', except: [changed] },
  });
});

test('it leaves the one exception of the card that you changed', () => {
  const subjects = [{ type: 'tasks.task', id: 'tidy' }];

  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: { name: 'ask', ruling: 'ask', except: [{ effects: ['garden.sow'], subjects }] },
    current: { name: 'ask', ruling: 'ask', except: [{ effects: ['garden.*'], subjects }] },
    isUnchanged: false,
    isTaskOver: false,
  });

  expect(picked).toStrictEqual({ kind: 'leave' });
});

test('it takes the card back whole beside the exception that an earlier card gave the task', () => {
  const subjects = [{ type: 'tasks.task', id: 'tidy' }];
  const earlier = { effects: ['garden.dig'], subjects };

  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 1,
    granted: {
      name: 'ask',
      ruling: 'ask',
      except: [earlier, { effects: ['garden.sow'], subjects }],
    },
    current: { name: 'ask', ruling: 'ask', except: [earlier] },
    isUnchanged: false,
    isTaskOver: false,
  });

  expect(picked).toStrictEqual({ kind: 'gone' });
});

test.each<[string, RuleBody['except'], 'leave' | 'gone']>([
  [
    'still there',
    [{ effects: ['garden.*'], subjects: [{ type: 'tasks.task', id: 'tidy' }] }],
    'leave',
  ],
  ['gone by now', [{ actors: ['guest'] }], 'gone'],
])('it reads an exception that you had changed before a trim as %s', (_title, except, kind) => {
  const picked = pickTakenBack({
    change: 'excepted',
    blocks: 0,
    leftFor: { type: 'tasks.task', id: 'tidy' },
    granted: { name: 'ask', ruling: 'ask' },
    current: { name: 'ask', ruling: 'ask', except },
    isUnchanged: false,
    isTaskOver: true,
  });

  expect(picked.kind).toBe(kind);
});
