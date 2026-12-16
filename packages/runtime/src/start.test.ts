import { expect, test } from 'bun:test';
import { bundle } from './bundle.ts';
import { plan } from './plan.ts';
import { start } from './start.ts';
import { buildTestFeature } from './test-utils/build-test-feature.ts';
import { buildTestResource } from './test-utils/build-test-resource.ts';
import type { Worker } from './types.ts';

function setupTest() {
  const events: string[] = [];

  return {
    events,
    resource: (name: string) => buildTestResource(name, events),
    failingResource: (name: string) => buildTestResource(name, events, true),
    worker: (name: string, grant: readonly string[]): Worker => ({
      grant,
      attach: () => {
        events.push(`attach ${name}`);

        return { close: () => events.push(`detach ${name}`) };
      },
    }),
  };
}

test('it opens the store, then resources, then attaches workers, and stops in reverse', async () => {
  const ctx = setupTest();
  const shelf = buildTestFeature('shelf');

  const leaf = {
    ...shelf,
    resources: [ctx.resource('lamp')],
    workers: [ctx.worker('door', ['shelf.write'])],
  };

  const server = start(
    plan({ store: ctx.resource('store'), policy: () => 'allow', features: [leaf] }),
  );

  await server.ready;

  const report = await server.stop();

  expect({ report, events: ctx.events }).toStrictEqual({
    report: { ok: true, cleanupErrors: [] },
    events: ['open store', 'open lamp', 'attach door', 'detach door', 'close lamp', 'close store'],
  });
});

test('it opens once a resource that two leaves in different bundles hold', async () => {
  const ctx = setupTest();
  const lamp = ctx.resource('lamp');
  const left = bundle({ features: [{ ...buildTestFeature('shelf'), resources: [lamp] }] });
  const right = bundle({ features: [{ ...buildTestFeature('bench'), resources: [lamp] }] });

  const server = start(
    plan({ store: ctx.resource('store'), policy: () => 'allow', features: [left, right] }),
  );

  await server.ready;

  await server.stop();

  expect(ctx.events).toStrictEqual(['open store', 'open lamp', 'close lamp', 'close store']);
});

test('it closes what it opened and attaches no worker when a later open fails', async () => {
  const ctx = setupTest();

  const leaf = {
    ...buildTestFeature('shelf'),
    resources: [ctx.failingResource('lamp')],
    workers: [ctx.worker('door', [])],
  };

  const server = start(
    plan({ store: ctx.resource('store'), policy: () => 'allow', features: [leaf] }),
  );

  const startup = await server.ready.then(() => 'started').catch(String);
  const report = await server.stop();

  expect({ startup, report, events: ctx.events }).toStrictEqual({
    startup: 'Error: lamp failed to open',
    report: { ok: false, startupError: new Error('lamp failed to open'), cleanupErrors: [] },
    events: ['open store', 'close store'],
  });
});

test('it opens nothing when a worker grant names an operation no leaf declares', async () => {
  const ctx = setupTest();
  const leaf = { ...buildTestFeature('shelf'), workers: [ctx.worker('door', ['shelf.wipe'])] };

  const server = start(
    plan({ store: ctx.resource('store'), policy: () => 'allow', features: [leaf] }),
  );

  const startup = await server.ready.then(() => 'started').catch(String);

  await server.stop();

  expect({ startup, events: ctx.events }).toStrictEqual({
    startup: 'Error: cannot expose shelf.wipe: not assembled',
    events: [],
  });
});

test('it limits a worker caller to its grant', async () => {
  const ctx = setupTest();
  const indexes: unknown[] = [];

  const door: Worker = {
    grant: ['shelf.write'],
    attach: (attached) => {
      indexes.push(attached.forActor({ id: 'visitor', role: 'guest' }).execute.index);

      return { close: () => null };
    },
  };

  const leaf = { ...buildTestFeature('shelf'), workers: [door] };
  const features = [leaf, buildTestFeature('bench')];
  const server = start(plan({ store: ctx.resource('store'), policy: () => 'allow', features }));

  await server.ready;

  await server.stop();

  expect(indexes).toStrictEqual([
    [{ feature: 'shelf', summary: 'The shelf labels', operations: ['write'] }],
  ]);
});

test('it runs a held write once when the owner approves it twice', async () => {
  const ctx = setupTest();
  const shelf = buildTestFeature('shelf');

  const server = start(
    plan({ store: ctx.resource('store'), policy: () => 'ask', features: [shelf] }),
  );

  const app = await server.ready;

  const held = await app
    .forActor({ id: 'ada', role: 'owner' })
    .run((api) => api.shelf.write({ label: 'seed tray' }));

  const [pending] = app.owner.pending();
  const heldID = pending?.id ?? 'nothing-held';

  const first = await app.owner.answer(heldID, 'approve');
  const second = await app.owner.answer(heldID, 'approve');

  await server.stop();

  expect({ held: held.kind, first: first.kind, second: second.kind }).toStrictEqual({
    held: 'held',
    first: 'settled',
    second: 'already-settled',
  });

  expect(shelf.written).toStrictEqual(['seed tray']);
});

test('it refuses a run after stop', async () => {
  const ctx = setupTest();

  const server = start(
    plan({
      store: ctx.resource('store'),
      policy: () => 'allow',
      features: [buildTestFeature('shelf')],
    }),
  );

  const app = await server.ready;

  await server.stop();

  const run = await app
    .forActor({ id: 'ada', role: 'owner' })
    .run((api) => api.shelf.write({ label: 'late' }));

  expect(run).toStrictEqual({
    kind: 'stopped',
    steps: [],
    reason: 'not admitted: host is stopping',
  });
});

test('it keeps the grant it checked when the worker list changes during startup', async () => {
  const ctx = setupTest();
  const grant = ['shelf.write'];
  const indexes: unknown[] = [];

  const door: Worker = {
    grant,
    attach: (attached) => {
      indexes.push(attached.forActor({ id: 'visitor', role: 'guest' }).execute.index);

      return { close: () => null };
    },
  };

  const store = {
    ...ctx.resource('store'),
    open: () => {
      grant.push('bench.write');
    },
  };

  const features = [{ ...buildTestFeature('shelf'), workers: [door] }, buildTestFeature('bench')];
  const server = start(plan({ store, policy: () => 'allow', features }));

  await server.ready;

  await server.stop();

  expect(indexes).toStrictEqual([
    [{ feature: 'shelf', summary: 'The shelf labels', operations: ['write'] }],
  ]);
});

test('it refuses to start a plan a second time and opens nothing', async () => {
  const ctx = setupTest();

  const planned = plan({
    store: ctx.resource('store'),
    policy: () => 'allow',
    features: [buildTestFeature('shelf')],
  });

  const first = start(planned);

  await first.ready;

  await first.stop();

  const second = start(planned);

  const startup = await second.ready.then(() => 'started').catch(String);

  await second.stop();

  expect({ startup, events: ctx.events }).toStrictEqual({
    startup: 'Error: this plan has already started; make a new plan to start again',
    events: ['open store', 'close store'],
  });
});

test('it attaches each worker through the worker object it was given', async () => {
  const ctx = setupTest();

  const door = {
    grant: [],
    label: 'door',
    attach() {
      ctx.events.push(`attach ${this.label}`);

      return { close: () => null };
    },
  };

  const leaf = { ...buildTestFeature('shelf'), workers: [door] };

  const server = start(
    plan({ store: ctx.resource('store'), policy: () => 'allow', features: [leaf] }),
  );

  await server.ready;

  const report = await server.stop();

  expect({ report, events: ctx.events }).toStrictEqual({
    report: { ok: true, cleanupErrors: [] },
    events: ['open store', 'attach door', 'close store'],
  });
});
