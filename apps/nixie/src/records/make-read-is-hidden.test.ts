import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeReadIsHidden } from './make-read-is-hidden.ts';

// Two features, each of which hides one record.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const readIsHidden = makeReadIsHidden([
    (_wired, _actor, subject) => Promise.resolve(subject.id === 'hidden-by-first'),
    (_wired, _actor, subject) => Promise.resolve(subject.id === 'hidden-by-second'),
  ]);

  return {
    read: (id: string) =>
      testHost.host.writePorts((wired) =>
        readIsHidden(wired, { id: 'keen' }, { type: 'notebook.note', id }),
      ),
  };
}

test.each([
  ['a record that the first feature hides', 'hidden-by-first', true],
  ['a record that a later feature hides', 'hidden-by-second', true],
  ['a record that no feature hides', 'shown', false],
])('it answers for %s', async (_name, id, expected) => {
  const ctx = await setupTest();
  const isHidden = await ctx.read(id);

  expect(isHidden).toBe(expected);
});
