import { expect, test } from 'bun:test';
import { buildSkillRecords } from './build-skill-records.ts';

function setupTest() {
  let next = 0;

  return {
    identity: {
      writerID: 'assistant',
      ownerID: 'owner',
      eventIDOf: (sequence: number) => `history-${String(sequence)}`,
      newID: () => {
        next += 1;

        return `id-${String(next)}`;
      },
      newShortID: () => 's0001',
    },
  };
}

test('it writes and retires a v1 skill as the assistant, copied from each of its v1 records', () => {
  const ctx = setupTest();

  const records = buildSkillRecords(
    {
      name: 'compost',
      version: 'v-compost',
      files: { 'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it.\n' },
      writtenAtMs: 1000,
      retiredAtMs: 5000,
      isUndone: false,
      sourceSequences: [3, 7],
    },
    ctx.identity,
  );

  expect(
    records.map((record) => ({
      kind: record.kind,
      actorID: record.actorID,
      atMs: record.atMs,
      references: record.references,
    })),
  ).toStrictEqual([
    {
      kind: 'skills.skill-written',
      actorID: 'assistant',
      atMs: 1000,
      references: [
        { role: 'copied-from', target: { type: 'event', id: 'history-3' } },
        { role: 'copied-from', target: { type: 'event', id: 'history-7' } },
      ],
    },
    {
      kind: 'skills.skill-retired',
      actorID: 'assistant',
      atMs: 5000,
      references: expect.anything(),
    },
  ]);
});
