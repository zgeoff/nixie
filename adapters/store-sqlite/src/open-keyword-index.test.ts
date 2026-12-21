import { Database } from 'bun:sqlite';
import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { openKeywordIndex } from './open-keyword-index.ts';

// Watches every statement the index sends SQLite from the moment it opens, so a test can read the
// plan of each one, and see whether it finds its row by row number or reads every row.
function setupTest() {
  const spies = [
    spyOn(Database.prototype, 'query'),
    spyOn(Database.prototype, 'prepare'),
    spyOn(Database.prototype, 'run'),
    spyOn(Database.prototype, 'exec'),
  ];

  onTestFinished(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  // Each distinct statement that names the entries' table, with the database it ran on. The
  // statement that creates the table reads no rows, so it is left out.
  const collectStatements = () => {
    const statements = new Map<string, Database>();

    for (const spy of spies) {
      for (const [place, args] of spy.mock.calls.entries()) {
        const [sql] = args;
        const db = spy.mock.contexts[place];

        if (
          typeof sql === 'string' &&
          sql.includes('keyword_index') &&
          !/^\s*CREATE\b/iu.test(sql) &&
          db instanceof Database
        ) {
          statements.set(sql, db);
        }
      }
    }

    return [...statements];
  };

  const index = openKeywordIndex();

  onTestFinished(() => {
    index.close();
  });

  const setEntries = (entries: Readonly<Record<string, string>>) => {
    for (const [key, text] of Object.entries(entries)) {
      index.set(key, text.split(' '));
    }
  };

  const readKeys = (words: string, query: Parameters<typeof index.readMatches>[1]) =>
    index.readMatches(words.split(' '), query).map((match) => match.key);

  return {
    index,
    setEntries,
    readKeys,
    readStatementPlans: () =>
      collectStatements().map(([sql, db]) => ({
        statement: sql.replaceAll(/\s+/gu, ' ').trim(),
        plan: db
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .values()
          .map((row) => String(row.at(-1))),
      })),
  };
}

test('it ranks the entries that hold any query word, best first, with higher scores for better matches', () => {
  const ctx = setupTest();

  ctx.setEntries({
    'item-a': 'library closes six',
    'item-b': 'library Elm Street closes six Sundays',
    'item-c': 'Allergic hazelnuts',
  });

  const found = ctx.index.readMatches(['Sundays', 'library'], { limit: 10 });

  expect(found.map((match) => match.key)).toStrictEqual(['item-b', 'item-a']);
  expect(found[0]?.score).toBeGreaterThan(found[1]?.score ?? Number.POSITIVE_INFINITY);
  expect(found[1]?.score).toBePositive();
});

test('it matches only the entries that hold every query word when every word counts', () => {
  const ctx = setupTest();

  ctx.setEntries({
    'item-a': 'library closes six',
    'item-b': 'library Elm Street closes six Sundays',
    'item-c': 'Sundays swim',
  });

  expect(ctx.readKeys('Sundays library', { limit: 10, isEveryWord: true })).toStrictEqual([
    'item-b',
  ]);
});

test('it keeps "before" apart from "after" when the words of both and of the query are kept whole', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'book before dawn', 'item-b': 'book after dawn' });

  expect(ctx.readKeys('book before dawn', { limit: 10, isEveryWord: true })).toStrictEqual([
    'item-a',
  ]);
});

test('it matches nothing for a removed key, even when every word counts', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'gate code', 'item-b': 'gate hinge' });
  ctx.index.remove('item-a');

  expect(ctx.readKeys('gate code', { limit: 10, isEveryWord: true })).toStrictEqual([]);
});

test('it matches nothing when every word counts and each query word is excluded', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'Nixie keeps spare key list' });

  expect(
    ctx.readKeys('Nixie', { limit: 10, excludedWords: ['Nixie'], isEveryWord: true }),
  ).toStrictEqual([]);
});

test('it matches a word through its porter stem and a composed accent to a decomposed one', () => {
  const ctx = setupTest();

  ctx.setEntries({
    'item-a': 'Prefers window seats trains',
    'item-b': `sister lives ${'München'.normalize('NFD')}`,
    'item-c': 'Allergic hazelnuts',
  });

  expect(ctx.readKeys('train', { limit: 10 })).toStrictEqual(['item-a']);
  expect(ctx.readKeys('München'.normalize('NFC'), { limit: 10 })).toStrictEqual(['item-b']);
});

test('it drops a query word whose stems all belong to an excluded word, in any case or form', () => {
  const ctx = setupTest();

  ctx.setEntries({
    'item-a': 'Nixie keeps spare key list',
    'item-b': 'spare key sits blue flowerpot',
    'item-c': 'Avery Quinn swims Tuesday',
  });

  const possessive = ctx.readKeys("NIXIE's flowerpot", { limit: 10, excludedWords: ['nixies'] });
  const nameOnly = ctx.readKeys('Nixie', { limit: 10, excludedWords: ['Nixie'] });
  const fullName = ctx.readKeys('quinn swims', { limit: 10, excludedWords: ['Avery', 'Quinn'] });

  expect(possessive).toStrictEqual(['item-b']);
  expect(nameOnly).toStrictEqual([]);
  expect(fullName).toStrictEqual(['item-c']);
});

test('it drops every match in an index of 2 entries under a floor, and keeps them with none', () => {
  const ctx = setupTest();

  ctx.setEntries({
    'item-a': 'spare key blue flowerpot Tuesday',
    'item-b': 'dentist Tuesday nine',
  });

  expect(ctx.readKeys('flowerpot', { limit: 10, minScore: 0.25 })).toStrictEqual([]);
  expect(ctx.readKeys('Tuesday', { limit: 10 })).toIncludeSameMembers(['item-a', 'item-b']);
});

test('it leaves the excluded keys out before it applies the limit', () => {
  const ctx = setupTest();

  ctx.setEntries({
    'item-a': 'spare key',
    'item-b': 'spare key sits blue flowerpot',
    'item-c': 'Allergic hazelnuts',
  });

  const found = ctx.readKeys('spare key', { limit: 1, excludedKeys: ['item-a'] });

  expect(found).toStrictEqual(['item-b']);
});

test('it reads every character of a query word as text, never as search syntax', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'Prefers window seats' });

  const found = ctx.index.readMatches(['"window"', 'AND', '(NEAR*', 'seats:'], { limit: 10 });

  expect(found.map((match) => match.key)).toStrictEqual(['item-a']);
});

test('it replaces the words of a key that is set again, and forgets a removed key', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'Lives Elm Street', 'item-b': 'Works Elm Street' });
  ctx.index.set('item-a', ['Lives', 'Oak', 'Avenue']);
  ctx.index.remove('item-b');

  expect(ctx.readKeys('Elm', { limit: 10 })).toStrictEqual([]);
  expect(ctx.readKeys('Oak', { limit: 10 })).toStrictEqual(['item-a']);
});

test('it forgets the old words of an entry that is set again after another entry is removed', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'lemon cake', 'item-b': 'lemon tart', 'item-c': 'lemon curd' });
  ctx.index.remove('item-b');
  ctx.setEntries({ 'item-c': 'plum jam', 'item-b': 'plum tart' });

  expect([
    ctx.readKeys('lemon', { limit: 10 }),
    ctx.readKeys('plum', { limit: 10 }).toSorted(),
  ]).toStrictEqual([['item-a'], ['item-b', 'item-c']]);
});

// SQLite plans a read of every row of the table as `SCAN keyword_index VIRTUAL TABLE INDEX 0:`,
// with nothing after the colon, and a lookup by row number as `INDEX 0:=`.
test('it sets, replaces and removes entries with no statement that reads every row', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'lemon cake', 'item-b': 'lemon tart' });
  ctx.setEntries({ 'item-a': 'plum jam' });
  ctx.index.remove('item-b');

  expect(ctx.readStatementPlans()).toStrictEqual([
    { statement: 'INSERT INTO keyword_index (rowid, key, words) VALUES (?, ?, ?)', plan: [] },
    {
      statement: 'DELETE FROM keyword_index WHERE rowid = ?',
      plan: ['SCAN keyword_index VIRTUAL TABLE INDEX 0:='],
    },
  ]);
});

test('it finds nothing for a query with no words', () => {
  const ctx = setupTest();

  ctx.setEntries({ 'item-a': 'Prefers window seats' });

  expect(ctx.index.readMatches([], { limit: 10 })).toStrictEqual([]);
});
