import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeReadIsHidden } from './make-read-is-hidden.ts';

// One actor has memory off. A feature hides the record with the ID hidden.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const readIsHidden = makeReadIsHidden({
    readHasMemory: (_wired, actor) => Promise.resolve(actor.id !== 'forgetful'),
    features: [(_wired, _actor, subject) => Promise.resolve(subject.id === 'hidden')],
  });

  return {
    read: (actorID: string, type: string, id: string) =>
      testHost.host.writePorts((wired) => readIsHidden(wired, { id: actorID }, { type, id })),
  };
}

test.each([
  {
    name: 'a memory to an agent with memory off',
    actorID: 'forgetful',
    type: 'memory.item',
    id: 'shown',
    expected: true,
  },
  {
    name: 'a note to an agent with memory off',
    actorID: 'forgetful',
    type: 'notebook.note',
    id: 'shown',
    expected: false,
  },
  {
    name: 'a record that its feature hides',
    actorID: 'keen',
    type: 'notebook.note',
    id: 'hidden',
    expected: true,
  },
  {
    name: 'a memory to an agent with memory on',
    actorID: 'keen',
    type: 'memory.item',
    id: 'shown',
    expected: false,
  },
])('it answers for $name', async (row) => {
  const ctx = await setupTest();
  const isHidden = await ctx.read(row.actorID, row.type, row.id);

  expect(isHidden).toBe(row.expected);
});
