import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import type { ConnectorAction } from '../connector/types';
import { startGoogleConnections } from '../test-utils/start-google-connections';

async function setupTest() {
  const actions: ConnectorAction[] = [
    {
      tool: buildMockToolDefinition({ name: 'stub.read_mail' }),
      scopes: [],
      reconcile: { kind: 'none' },
    },
  ];

  const ctx = await startGoogleConnections({ actions });
  const connected = await ctx.connect('code-work');

  invariant(connected.kind === 'finished', 'the consent finishes');

  const [row] = await ctx.readRows();

  invariant(row, 'the connection is stored');

  return {
    ...ctx,
    row,
    readHead: async () => {
      const [newest] = await readRecords(ctx.log, {
        afterSequence: 0,
        order: 'newest',
        limit: 1,
      });

      return newest?.record.sequence ?? 0;
    },
    readStatus: async () => {
      const listed = await ctx.connections.readAttention();

      return listed.map((entry) => [entry.connection, entry.status, entry.removedTools]);
    },
  };
}

test('#writeConnectionOff turns a connection off, and the status entry names it disconnected with every tool it stops', async () => {
  const ctx = await setupTest();
  const result = await ctx.connections.turnConnectionOff(ctx.row.short_id);

  expect({ result, status: await ctx.readStatus() }).toStrictEqual({
    result: { kind: 'changed' },
    status: [[ctx.row.short_id, 'disconnected', ['stub.read_mail']]],
  });
});

test('#writeConnectionOff lists the connection as disconnected for the user, with its account kept', async () => {
  const ctx = await setupTest();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const [listed] = await ctx.connections.list();

  expect([listed?.status, listed?.account, listed?.forget]).toStrictEqual([
    'disconnected',
    'work@example.test',
    null,
  ]);
});

test('#writeConnectionOff keeps the grant, so turning the connection on again needs no new consent', async () => {
  const ctx = await setupTest();
  const before = await ctx.readRow(ctx.row.connection_id);

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const on = await ctx.connections.turnConnectionOn(ctx.row.short_id);
  const after = await ctx.readRow(ctx.row.connection_id);
  const status = await ctx.readStatus();
  const consentRows = await ctx.readConsentRows();

  expect({
    on,
    status,
    isSameGrant:
      after?.token_key_id === before?.token_key_id &&
      after?.removal_counter === before?.removal_counter &&
      after?.token_fingerprint === before?.token_fingerprint,
    consents: consentRows.length,
  }).toStrictEqual({
    on: { kind: 'changed' },
    status: [],
    isSameGrant: true,
    consents: 0,
  });
});

test('#writeConnectionOff lets a call through the connection work after it is turned on again', async () => {
  const ctx = await setupTest();

  ctx.google.apiAnswers.set('/gmail/v1/users/me/profile', { status: 200, body: '{}' });

  await ctx.connections.turnConnectionOff(ctx.row.short_id);
  await ctx.connections.turnConnectionOn(ctx.row.short_id);

  const [live] = await ctx.connections.readLiveContexts();

  invariant(live, 'the connection lives');

  const response = await live.fetch(`${ctx.provider.apiOrigin}/gmail/v1/users/me/profile`);

  expect(response.status).toBe(200);
});

test('#writeConnectionOff stops a call through a context that was read before the connection went off', async () => {
  const ctx = await setupTest();
  const [live] = await ctx.connections.readLiveContexts();

  invariant(live, 'the connection lives');

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const outcome = await live
    .fetch(`${ctx.provider.apiOrigin}/gmail/v1/users/me/profile`)
    .then(() => 'answered')
    .catch((error: unknown) => (error instanceof Error ? error.message : 'not an error'));

  expect(outcome).toBe('the user turned this connection off');
});

test('#writeConnectionOff tells a call that the connection is disconnected, and where to turn it on', async () => {
  const ctx = await setupTest();
  const [live] = await ctx.connections.readLiveContexts();

  invariant(live, 'the connection lives');

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const unavailable = await live.readUnavailable();

  expect(unavailable).toStrictEqual({
    status: 'disconnected',
    sinceMs: expect.any(Number),
    reconnectPath: '/admin',
  });
});

test('#writeConnectionOff changes nothing for a connection that is off already, and writes no second record', async () => {
  const ctx = await setupTest();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const again = await ctx.connections.turnConnectionOff(ctx.row.short_id);
  const records = await ctx.readRecordPayloads('connection.turned_off');

  expect({ again, records }).toStrictEqual({
    again: { kind: 'unchanged' },
    records: [{ connection: ctx.row.connection_id }],
  });
});

test('#writeConnectionOff changes nothing and writes no record when its guard refuses', async () => {
  const ctx = await setupTest();

  const refused = await ctx.connections.turnConnectionOff(ctx.row.short_id, () =>
    Promise.resolve(false),
  );

  const records = await ctx.readRecordPayloads('connection.turned_off');

  expect({ refused, records, status: await ctx.readStatus() }).toStrictEqual({
    refused: { kind: 'refused' },
    records: [],
    status: [],
  });
});

test('#writeConnectionOff finds no connection for a short ID that none holds', async () => {
  const ctx = await setupTest();
  const result = await ctx.connections.turnConnectionOff('unknownconn');

  expect(result).toStrictEqual({
    kind: 'connection_not_found',
  });
});

test('#writeConnectionOff never names a connection whose forget has begun, and refuses to turn it on', async () => {
  const ctx = await setupTest();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);
  await ctx.connections.forgetConnection(ctx.row.short_id);

  const on = await ctx.connections.turnConnectionOn(ctx.row.short_id);
  const off = await ctx.connections.turnConnectionOff(ctx.row.short_id);
  const [listed] = await ctx.connections.list();

  expect({ status: await ctx.readStatus(), on, off, listed: listed?.status }).toStrictEqual({
    status: [],
    on: { kind: 'connection_not_found' },
    off: { kind: 'connection_not_found' },
    listed: 'forgotten',
  });
});

test('#writeConnectionOff leaves a forget of an off connection to finish as it does for any other', async () => {
  const ctx = await setupTest();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const forgotten = await ctx.connections.forgetConnection(ctx.row.short_id);

  expect(forgotten).toMatchObject({ kind: 'forgotten' });
});

test('#writeConnectionOff reads the change as an event, and the turn on as a line of its own', async () => {
  const ctx = await setupTest();
  const before = await ctx.readHead();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  const afterOff = await ctx.readHead();

  await ctx.connections.turnConnectionOn(ctx.row.short_id);

  const events = await ctx.connections.readStatusEvents({
    after: before,
    through: await ctx.readHead(),
  });

  expect(
    events.map((event) => [event.kind, 'status' in event ? event.status : null]),
  ).toStrictEqual([
    ['changed', 'disconnected'],
    ['turned_on', null],
  ]);

  expect(afterOff).toBeGreaterThan(before);
});

test('#writeConnectionOff names a forget in progress in no event', async () => {
  const ctx = await setupTest();
  const before = await ctx.readHead();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);
  await ctx.connections.forgetConnection(ctx.row.short_id);

  const events = await ctx.connections.readStatusEvents({
    after: before,
    through: await ctx.readHead(),
  });

  expect(events).toStrictEqual([]);
});

test('#writeConnectionOff keeps a connection that is off out of the break and the notice of a long break', async () => {
  const ctx = await setupTest();

  await ctx.connections.turnConnectionOff(ctx.row.short_id);

  ctx.clock.advance(10 * 24 * 60 * 60 * 1000);

  const noticed = await ctx.connections.runStatusWatch();

  expect(noticed).toBe(0);
});
