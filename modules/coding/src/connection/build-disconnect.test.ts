import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it offers no coding tool until a service is connected', async () => {
  const ctx = await startCodingHost();

  const result = await ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'no-service' } });
});

test('it leaves the sessions running in the service when you disconnect it', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.readAs(null, 'coding.disconnect', {});

  const work = await ctx.readWork();

  expect({ work, sessions: ctx.outside.listSessions() }).toMatchObject({
    work: null,
    sessions: [{ state: 'running' }],
  });
});

test('it keeps in Activity how many sessions keep running after a disconnect', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.readAs(null, 'coding.disconnect', {});

  const activity = await ctx.readAs(null, 'kernel.activity', {});

  expect(activity).toMatchObject({
    records: expect.arrayContaining([
      expect.objectContaining({
        operation: 'coding.disconnect',
        summary: {
          sentence: 'Disconnect the coding service',
          fields: [{ label: 'Sessions that keep running', value: '1' }],
        },
      }),
    ]),
  });
});

test('it signs in with the name that you gave', async () => {
  const ctx = await startCodingHost();

  await ctx.connect({ principal: 'garden-helper' });
  await ctx.start('home');

  expect(ctx.outside.getPrincipal()).toBe('garden-helper');
});

test('it refuses a second service, and keeps the sessions for a new key of the same one', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  const other = await ctx.connect({ url: 'https://other.example' });

  await ctx.connect({ key: 'plum-plum-plum-plum' });

  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({ other, listed }).toMatchObject({
    other: { kind: 'refused', refusal: { kind: 'other-service', url: 'https://coding.example' } },
    listed: { sessions: [{ state: 'running' }] },
  });
});

test('it marks no new key as refused when the service refused the old one', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.setFailure('read', { kind: 'key-refused', reason: 'expired' });

  const held = ctx.outside.holdNextReply('read');
  const reading = ctx.sendAs('home', 'coding.read', { codingID });

  await held.reached;

  await ctx.connect({ key: 'plum-plum-plum-plum' });

  held.release();

  await reading;

  const service = await ctx.readAs(null, 'coding.read-service', {});

  expect(JSON.stringify(service)).not.toContain('expired');
});
