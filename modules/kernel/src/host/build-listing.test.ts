import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestHost } from '../test-utils/start-test-host.ts';

test('it gives every listing of an operation the same schemas, worked out once', async () => {
  const testHost = await startTestHost({ features: [] });

  const find = () =>
    testHost
      .capability()
      .list()
      .find((listing) => listing.operation === 'kernel.pause');

  const first = find();
  const second = find();

  invariant(first !== undefined && second !== undefined, 'the host lists kernel.pause');

  expect([second.input === first.input, second.output === first.output]).toStrictEqual([
    true,
    true,
  ]);
});
