import { expect, test } from 'bun:test';
import { setImmediate } from 'node:timers/promises';
import { inspect } from 'node:util';
import { TEST_TOKEN } from '@impz/testing';
import { startHostImpd } from '../test-utils/start-host-impd.ts';
import type { ImpPort } from '../types.ts';
import { buildImpPort } from './build-imp-port.ts';

async function setupTest() {
  const imp = await startHostImpd();

  return {
    impd: imp.impd,
    startImpd: startHostImpd,
    buildPort: (token: string) => buildImpPort({ url: imp.impd.url, token }),
    createImp: (name: string, port = imp.port) =>
      port.createImp({
        name,
        image: 'guest',
        vcpus: 1,
        memoryMib: 256,
        diskMib: 1024,
        labels: {},
      }),

    // the error's own texts and its cause's
    readTexts: (error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;

      return [error, cause]
        .filter((held) => held instanceof Error)
        .map((held) => `${held.message}\n${held.stack ?? ''}`)
        .join('\n');
    },
  };
}

test('it reports the boot failure when impd accepts a create but lacks memory', async () => {
  const ctx = await setupTest();
  const limited = await ctx.startImpd({ env: { IMP_RAM_BUDGET_MIB: '128' } });

  await limited.impd.seedImage('guest');

  await expect(ctx.createImp('shed', limited.port)).rejects.toThrow(
    'impd refused the create: RAM_BUDGET_EXCEEDED',
  );
});

interface AcceptedChange {
  readonly title: string;
  readonly procedure: string;
  readonly change: (port: ImpPort) => Promise<void>;
  readonly call: string;
}

test.each<AcceptedChange>([
  {
    title: 'a create',
    procedure: 'imps/create',
    change: (port) =>
      port.createImp({
        name: 'shed',
        image: 'guest',
        vcpus: 1,
        memoryMib: 256,
        diskMib: 1024,
        labels: {},
      }),
    call: 'create',
  },
  {
    title: 'a wake',
    procedure: 'imps/wake',
    change: (port) => port.wakeImp('shed'),
    call: 'wake',
  },
  {
    title: 'a sleep',
    procedure: 'imps/sleep',
    change: (port) => port.sleepImp('shed'),
    call: 'sleep',
  },
  {
    title: 'a removal',
    procedure: 'imps/remove',
    change: (port) => port.removeImp('shed'),
    call: 'removal',
  },
])('it fails $title that impd accepts and then fails, and cuts the token from it', async (row) => {
  const ctx = await setupTest();

  ctx.impd.fail(row.procedure, {
    status: 200,
    body: { json: { operationID: 'work', state: 'running', result: null, error: null } },
  });

  ctx.impd.fail('operations/wait', {
    status: 200,
    body: {
      json: {
        id: 'work',
        state: 'failed',
        revision: 1,
        steps: [],
        error: { code: `WORK_FAILED_${TEST_TOKEN}`, message: `refused ${TEST_TOKEN}` },
      },
    },
  });

  const [result] = await Promise.allSettled([row.change(ctx.buildPort(TEST_TOKEN))]);

  const error: unknown = result.status === 'rejected' ? result.reason : null;

  expect(error).toMatchObject({
    message: `impd refused the ${row.call}: WORK_FAILED_[secret removed] refused [secret removed]`,
    cause: { code: 'WORK_FAILED_[secret removed]', message: 'refused [secret removed]' },
  });

  expect(inspect(error, { depth: null })).not.toInclude(TEST_TOKEN);
});

test('it keeps the token out of the data of an error that ends the wait for a removal', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('imps/remove', {
    status: 200,
    body: { json: { operationID: 'work', state: 'running', result: null, error: null } },
  });

  ctx.impd.fail('operations/wait', {
    code: 'FORBIDDEN',
    status: 403,
    message: 'may not wait',
    data: { detail: TEST_TOKEN },
  });

  const [result] = await Promise.allSettled([ctx.buildPort(TEST_TOKEN).removeImp('shed')]);

  const error: unknown = result.status === 'rejected' ? result.reason : null;

  expect(error).toMatchObject({ message: 'impd refused the removal: FORBIDDEN may not wait' });
  expect(inspect(error, { depth: null })).not.toInclude(TEST_TOKEN);
});

test('it takes a sleep and a removal of an imp that impd does not hold as no error', async () => {
  const ctx = await setupTest();

  const port = ctx.buildPort(TEST_TOKEN);

  const changes = await Promise.allSettled([port.sleepImp('shed'), port.removeImp('shed')]);

  expect(changes.map((change) => change.status)).toStrictEqual(['fulfilled', 'fulfilled']);
});

interface QuotingCall {
  readonly title: string;
  readonly procedure: string;
  readonly call: (port: ImpPort) => Promise<unknown>;
  readonly message: string;
}

test.each<QuotingCall>([
  {
    title: 'a create',
    procedure: 'imps/create',
    call: (port) =>
      port.createImp({
        name: 'shed',
        image: 'guest',
        vcpus: 1,
        memoryMib: 256,
        diskMib: 1024,
        labels: {},
      }),
    message: 'impd refused the create: FORBIDDEN Bearer [secret removed] may not do this',
  },
  {
    title: 'a wake',
    procedure: 'imps/wake',
    call: (port) => port.wakeImp('shed'),
    message: 'impd refused the wake: FORBIDDEN Bearer [secret removed] may not do this',
  },
  {
    title: 'the check at start',
    procedure: 'system/info',
    call: (port) => port.readFeatures(),
    message: 'Bearer [secret removed] may not do this',
  },
  {
    title: 'an image add',
    procedure: 'images/add',
    call: (port) =>
      port.addImage({
        name: 'guest',
        digest: 'sha256:beans',
        ref: 'example.test/guest@sha256:beans',
      }),
    message: 'Bearer [secret removed] may not do this',
  },
  {
    title: 'a removal',
    procedure: 'imps/remove',
    call: (port) => port.removeImp('shed'),
    message: 'Bearer [secret removed] may not do this',
  },
  {
    title: 'a sleep',
    procedure: 'imps/sleep',
    call: (port) => port.sleepImp('shed'),
    message: 'Bearer [secret removed] may not do this',
  },
  {
    title: 'a read of an imp',
    procedure: 'imps/get',
    call: (port) => port.readImpState('shed'),
    message: 'Bearer [secret removed] may not do this',
  },
  {
    title: 'a list of the imps',
    procedure: 'imps/list',
    call: (port) => port.listImps(),
    message: 'Bearer [secret removed] may not do this',
  },
  {
    title: 'a command that gets no ticket',
    procedure: 'exec/ticket',
    call: (port) => port.openExec('shed', ['true'], { env: {}, killGraceMs: 0 }),
    message: 'Bearer [secret removed] may not do this',
  },
])('it cuts a token of 6 characters from the error of $title and from its cause', async (row) => {
  const ctx = await setupTest();

  ctx.impd.fail(row.procedure, {
    code: 'FORBIDDEN',
    status: 403,
    message: 'Bearer bean42 may not do this',
  });

  const [settled] = await Promise.allSettled([row.call(ctx.buildPort('bean42'))]);

  const error: unknown = settled.status === 'rejected' ? settled.reason : null;

  expect(error).toMatchObject({ message: row.message });
  expect(ctx.readTexts(error)).not.toInclude('bean42');
});

test('it keeps the code of an error it cuts the token from', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('images/list', {
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: "can't check bean42 yet",
  });

  await expect(ctx.buildPort('bean42').listImages()).rejects.toMatchObject({
    code: 'SERVICE_UNAVAILABLE',
    message: "can't check [secret removed] yet",
  });
});

test('it cuts the token from the error of a command that impd refuses', async () => {
  const ctx = await setupTest();

  await ctx.impd.seedImage('guest');
  await ctx.createImp('shed');

  ctx.impd.refuseExec({ code: 'FORBIDDEN', message: `${TEST_TOKEN} may not run this` });

  const exec = await ctx
    .buildPort(TEST_TOKEN)
    .openExec('shed', ['true'], { env: {}, killGraceMs: 0 });

  // The exit rejects while nothing waits for it, as after a start that failed.
  const [started] = await Promise.allSettled([exec.started]);

  await setImmediate();

  const [written] = await Promise.allSettled([exec.write(new Uint8Array(1))]);
  const [exit] = await Promise.allSettled([exec.exit]);

  expect(
    [started, written, exit].map((one) =>
      one.status === 'rejected' ? ctx.readTexts(one.reason) : 'settled',
    ),
  ).toSatisfyAll(
    (texts: string) => texts.includes('[secret removed] may not') && !texts.includes(TEST_TOKEN),
  );
});

test('it leaves an error as it is when the token file was empty', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('images/list', { code: 'UNAUTHORIZED', status: 401, message: 'no token' });

  await expect(ctx.buildPort('').listImages()).rejects.toThrow('no token');
});
