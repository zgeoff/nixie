import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import type { Ruling } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { secrets } from '../service/secrets.ts';
import { buildKeyring, buildPasswordBinding } from './build-keyring.ts';
import { createStandInBrowser } from './create-stand-in-browser.ts';

async function setupTest() {
  const browser = createStandInBrowser();

  browser.goTo('shed', { origin: 'https://shed.test', text: 'In as {E1}' });
  browser.goTo('barn', { origin: 'https://barn.test', text: 'In as {E1}' });

  const sent: { url: string; auth: string; body: string }[] = [];

  const replies = new Map<string, () => Promise<Response>>();

  const build = () => {
    const keyring = buildKeyring();

    const service = secrets({
      network: {
        fetch: async (url, init) => {
          const body = typeof init.body === 'string' ? init.body : '';

          sent.push({ url, auth: new Headers(init.headers).get('authorization') ?? '', body });

          if (url.endsWith('/token') && !replies.has(url)) {
            return Response.json({ access_token: `live-${new URL(url).hostname}` });
          }

          const cut = Promise.withResolvers<never>();

          init.signal?.addEventListener('abort', () => {
            cut.reject(new Error('the request was cut'));
          });

          const reply = await Promise.race([replies.get(url)?.(), cut.promise]);

          return reply ?? new Response('ok');
        },
        connect: () => Promise.reject(new Error('the test opens no socket')),
      },
      openBrowser: browser.openBrowser,
    });

    return { keyring, service };
  };

  const first = build();
  const current = { parts: first };

  const host = await startTestHost({
    features: [first.keyring.feature],
    services: [first.service],
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.impact.widensAccess &&
        input.check.kind === 'new' &&
        input.operation !== 'kernel.answer'
          ? { kind: 'ask', reason: { text: 'it widens access', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const running = { host };

  const fill = (tab: string, ref: string) =>
    current.parts.keyring.passwords.fillPage({
      tab,
      fields: [{ control: 'E1', ref }],
      submit: 'E2',
      actionID: 'a1',
      signal: new AbortController().signal,
    });

  return {
    browser,
    sent,
    replies,
    fill,
    get keyring() {
      return current.parts.keyring;
    },
    get service() {
      return current.parts.service;
    },
    get host() {
      return running.host;
    },
    act: (operation: string, input: object) =>
      running.host.capability().actUnchecked(operation, input, {}),
    addServer: async (name: string) => {
      const head = await running.host.host.writePorts((wired) =>
        current.parts.keyring.servers.add(wired, {
          value: `refresh-${name}`,
          label: name,
          binding: {
            origins: [`https://${name}.test`],
            paths: ['/mcp/'],
            methods: ['POST'],
            placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
          },
          grant: {
            tokenURL: `https://${name}.test/token`,
            revokeURL: `https://${name}.test/revoke`,
            origins: [`https://${name}.test`],
            clientID: `nixie-at-${name}`,
            clientSecret: `client-secret-${name}`,
          },
        }),
      );

      return head.ref;
    },
    addPassword: async (site: string) => {
      const head = await running.host.host.writePorts((wired) =>
        current.parts.keyring.passwords.add(wired, {
          value: `password-for-${new URL(site).hostname}`,
          label: site,
          binding: buildPasswordBinding([site]),
        }),
      );

      return head.ref;
    },
    callServer: (name: string, ref: string) =>
      current.parts.keyring.servers.fetch(ref, `https://${name}.test/mcp/call`, {
        method: 'POST',
        body: '{}',
      }),
    end: () => running.host.runWorker('secrets.end-secrets'),
    restart: async () => {
      current.parts = build();

      running.host = await running.host.restart(
        [current.parts.keyring.feature],
        [current.parts.service],
      );
    },
  };
}

test('it signs in to each server at its own address, also after a restart', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');
  const barn = await ctx.addServer('barn');

  await ctx.callServer('shed', shed);
  await ctx.restart();
  await ctx.callServer('barn', barn);

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://shed.test/token',
      auth: '',
      body: expect.stringContaining('client_id=nixie-at-shed&client_secret=client-secret-shed'),
    },
    { url: 'https://shed.test/mcp/call', auth: 'Bearer live-shed.test', body: '' },
    {
      url: 'https://barn.test/token',
      auth: '',
      body: expect.stringContaining('client_id=nixie-at-barn&client_secret=client-secret-barn'),
    },
    { url: 'https://barn.test/mcp/call', auth: 'Bearer live-barn.test', body: '' },
  ]);

  expect(ctx.service.scrubText('client-secret-shed')).toBe('[secret removed]');
});

test("it sends one server's sign-in nowhere but to that server", async () => {
  const ctx = await setupTest();
  const shed = await ctx.addServer('shed');

  await ctx.addServer('barn');

  await expect(ctx.callServer('barn', shed)).rejects.toThrow(SecretRefusedError);

  expect(ctx.sent).toStrictEqual([]);
});

test('it types each password on its own site alone', async () => {
  const ctx = await setupTest();
  const shed = await ctx.addPassword('https://shed.test');
  const barn = await ctx.addPassword('https://barn.test');

  await ctx.fill('shed', shed);

  await expect(ctx.fill('barn', shed)).rejects.toThrow('this secret is not for https://barn.test');

  await ctx.fill('barn', barn);

  expect(ctx.browser.typed.map((entry) => entry.value)).toStrictEqual([
    'password-for-shed.test',
    'password-for-barn.test',
  ]);
});

test('it keeps no secret that has nowhere to go', async () => {
  const ctx = await setupTest();

  const adding = ctx.host.host.writePorts((wired) =>
    ctx.keyring.passwords.add(wired, { value: 'password-turnip', label: 'shed' }),
  );

  await expect(adding).rejects.toThrow('say where this password may go');
});

test('it asks before a password may go to one more site, and refuses an action that hides it', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addPassword('https://shed.test');

  const input = { ref, site: 'https://barn.test' };

  const hidden = await ctx.act('keyring.sneak-site', input);

  await expect(ctx.fill('barn', ref)).rejects.toThrow(SecretRefusedError);

  const asked = await ctx.act('keyring.allow-site', input);

  invariant(asked.kind === 'asked', `the change ended ${asked.kind}`);

  await expect(ctx.fill('barn', ref)).rejects.toThrow(SecretRefusedError);

  const questions = await ctx.host.capability().act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the card was drawn');

  const answered = await ctx.host.capability().act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  expect(answered).toMatchObject({
    value: { kind: 'answered', result: { kind: 'done', value: true } },
  });

  await ctx.fill('barn', ref);
  await ctx.fill('shed', ref);

  expect(hidden).toMatchObject({
    kind: 'failed',
    reason: expect.stringContaining('says that it widens access'),
  });

  expect(ctx.browser.typed).toHaveLength(2);
});

test('it sends a secret nowhere once its own sites were forgotten', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addPassword('https://shed.test');

  const bound = await ctx.host.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('subject_id')
      .where('kind', '=', 'secrets.bound')
      .executeTakeFirstOrThrow(),
  );

  await ctx.act('kernel.forget', { subject: { type: 'secrets.secret', id: bound.subject_id } });

  await expect(ctx.fill('shed', ref)).rejects.toThrow('so it goes nowhere');

  await ctx.restart();

  await expect(ctx.fill('shed', ref)).rejects.toThrow('so it goes nowhere');
});

test('it cuts a server that was turned off, keeps its sign-in, and goes on once it is on', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const reached = Promise.withResolvers<void>();

  ctx.replies.set('https://shed.test/mcp/call', () => {
    reached.resolve();

    return new Promise(() => {});
  });

  const running = ctx.callServer('shed', ref);

  await reached.promise;

  await ctx.host.host.writePorts((wired) => ctx.keyring.servers.turnOff(wired, ref));
  await Promise.allSettled([running]);

  ctx.replies.clear();

  await expect(ctx.callServer('shed', ref)).rejects.toThrow('the user turned this server off');

  const off = await ctx.host.host.readPorts((wired) => ctx.keyring.servers.list(wired));

  await ctx.host.host.writePorts((wired) => ctx.keyring.servers.turnOn(wired, ref));

  const reply = await ctx.callServer('shed', ref);

  await expect(running).rejects.toThrow();

  expect({ off: off.map((head) => head.isOff), status: reply.status }).toStrictEqual({
    off: [true],
    status: 200,
  });
});

test.each([
  ['it agrees', () => Promise.resolve(new Response('')), 'Revocation: confirmed. The server ended'],
  [
    'it refuses',
    () => Promise.resolve(new Response('', { status: 400 })),
    'Revocation: refused. The server would not end the grant, so end it at your account',
  ],
  [
    'nobody can reach it',
    () => Promise.reject(new Error('the line is down')),
    'Revocation: unknown. nixie could not tell whether the server ended the grant, so check',
  ],
] as const)('it tells the user how a disconnect went when %s', async (_name, reply, line) => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  ctx.replies.set('https://shed.test/revoke', reply);

  await ctx.act('keyring.disconnect', { ref });

  const before = await ctx.act('keyring.status', { ref });

  await ctx.end();
  await ctx.restart();

  const after = await ctx.act('keyring.status', { ref });

  expect(before).toMatchObject({
    value: { line: 'Revocation: pending. nixie has not asked the server yet.' },
  });

  expect(after).toMatchObject({ value: { line: expect.stringContaining(line) } });
  expect(ctx.sent.map((request) => request.url)).toStrictEqual(['https://shed.test/revoke']);
});

test('it keeps the new token of a renewal that ran while the server was turned off', async () => {
  const ctx = await setupTest();
  const ref = await ctx.addServer('shed');

  const reached = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Response>();

  ctx.replies.set('https://shed.test/token', () => {
    reached.resolve();

    return answer.promise;
  });

  const running = ctx.callServer('shed', ref);

  await reached.promise;

  await ctx.host.host.writePorts((wired) => ctx.keyring.servers.turnOff(wired, ref));

  answer.resolve(
    Response.json({ access_token: 'live-shed.test', refresh_token: 'refresh-shed-next' }),
  );

  await expect(running).rejects.toThrow('nixie cut the request');

  ctx.replies.clear();

  await ctx.host.host.writePorts((wired) => ctx.keyring.servers.turnOn(wired, ref));
  await ctx.callServer('shed', ref);
  await ctx.restart();
  await ctx.callServer('shed', ref);

  const renewals = ctx.sent.filter((request) => request.url.endsWith('/token'));

  expect(
    renewals.map((request) => new URLSearchParams(request.body).get('refresh_token')),
  ).toStrictEqual(['refresh-shed', 'refresh-shed-next']);
});
