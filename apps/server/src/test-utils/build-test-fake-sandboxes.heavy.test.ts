import { expect, test } from 'bun:test';
import { buildMockSandboxSpec } from '@heynixie/sandbox/test-utils';
import { buildTestFakeSandboxes } from './build-test-fake-sandboxes';
import { startTestServer } from './start-test-server';

test('it builds the fake guest behind the adapter', async () => {
  const server = await startTestServer();

  const fake = buildTestFakeSandboxes({
    log: server.context.log,
    definitions: server.context.definitions,
    toolTarget: server.endpoint.getToolTarget,
  });

  expect(fake.sandboxes).toMatchObject({ id: 'stub-guest' });
});

test('it retires the sandboxes an owner holds, which the owner then replaces', async () => {
  const server = await startTestServer();

  const fake = buildTestFakeSandboxes({
    log: server.context.log,
    definitions: server.context.definitions,
    toolTarget: server.endpoint.getToolTarget,
  });

  const spec = buildMockSandboxSpec({ kind: 'conversation', grants: [], owner: 'conversation' });

  const old = await fake.sandboxes.create(spec);
  const retired = await fake.retireSandboxes('conversation');
  const listed = await fake.sandboxes.list('conversation');

  expect(retired).toStrictEqual([old.id]);
  expect(listed.map((sandbox) => sandbox.isRetired)).toStrictEqual([true]);
});
