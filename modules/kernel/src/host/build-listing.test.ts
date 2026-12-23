import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestHost } from '../test-utils/start-test-host.ts';

test('it gives every listing of an operation the same schemas, worked out once', async () => {
  const testHost = await startTestHost({ features: [] });

  const find = () => testHost.capability().findListing('kernel.pause');
  const first = find();
  const second = find();

  invariant(first !== null && second !== null, 'the host lists kernel.pause');

  expect([second.input === first.input, second.output === first.output]).toStrictEqual([
    true,
    true,
  ]);
});

test('it refuses a change to a schema that every listing shares', async () => {
  const testHost = await startTestHost({ features: [] });

  const listing = testHost.capability().findListing('kernel.pause');

  invariant(listing !== null, 'the host lists kernel.pause');

  expect(() => Object.assign(listing.input, { description: 'A local label.' })).toThrow(TypeError);
});
