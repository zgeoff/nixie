import { expect, onTestFinished, test } from 'bun:test';
import { MalformedResponseError, ORPCError, createORPCClient } from '@orpc/client';
import type { ContractClient } from '../types';
import { buildRPCLink } from './build-rpc-link';
import { readErrorStatus } from './read-error-status';

interface SeenRequest {
  readonly authorization: string | null;
  readonly method: string;
  readonly url: string;
}

function setupTest() {
  const seen: SeenRequest[] = [];
  const answer = { respond: (): Response => Response.json({ json: { sessions: [] } }) };

  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      seen.push({
        authorization: request.headers.get('authorization'),
        method: request.method,
        url: request.url,
      });

      return answer.respond();
    },
  });

  onTestFinished(() => server.stop(true));

  return { seen, answer, origin: server.url.origin };
}

test('it sends a call to the rpc path under the base URL', async () => {
  const ctx = setupTest();

  const client = createORPCClient<ContractClient>(
    buildRPCLink({ fetch: (input, init) => fetch(input, init), baseURL: ctx.origin }),
  );

  const listed = await client.sessions.list();

  expect(listed).toStrictEqual({ sessions: [] });

  expect(ctx.seen).toStrictEqual([
    { authorization: null, method: 'POST', url: `${ctx.origin}/rpc/sessions/list` },
  ]);
});

test('it keeps the path prefix and the query string of the base URL on a call', async () => {
  const ctx = setupTest();

  const client = createORPCClient<ContractClient>(
    buildRPCLink({
      fetch: (input, init) => fetch(input, init),
      baseURL: `${ctx.origin}/garden/shed/?bed=north&row=2`,
    }),
  );

  await client.sessions.list();

  expect(ctx.seen.map((request) => request.url)).toStrictEqual([
    `${ctx.origin}/garden/shed/rpc/sessions/list?bed=north&row=2`,
  ]);
});

test('it reads the base URL again for each call', async () => {
  const ctx = setupTest();
  const base = { url: `${ctx.origin}/first` };

  const client = createORPCClient<ContractClient>(
    buildRPCLink({ fetch: (input, init) => fetch(input, init), baseURL: () => base.url }),
  );

  await client.sessions.list();

  base.url = `${ctx.origin}/second`;

  await client.sessions.list();

  expect(ctx.seen.map((request) => request.url)).toStrictEqual([
    `${ctx.origin}/first/rpc/sessions/list`,
    `${ctx.origin}/second/rpc/sessions/list`,
  ]);
});

test('it takes the origin and the path of a call from one read of the base URL', async () => {
  const ctx = setupTest();
  const other = Bun.serve({ port: 0, fetch: () => Response.json({ json: { sessions: [] } }) });

  onTestFinished(() => other.stop(true));

  const reads = [`${ctx.origin}/first`, `${other.url.origin}/second`];

  const client = createORPCClient<ContractClient>(
    buildRPCLink({
      fetch: (input, init) => fetch(input, init),
      baseURL: () => reads.shift() ?? `${other.url.origin}/third`,
    }),
  );

  await client.sessions.list();

  expect(ctx.seen.map((request) => request.url)).toStrictEqual([
    `${ctx.origin}/first/rpc/sessions/list`,
  ]);
});

test('it gives a headers callback every property of the context the caller passed', async () => {
  const ctx = setupTest();
  const context = Object.defineProperty({}, 'grower', { value: 'pear', enumerable: false });

  const client = createORPCClient<ContractClient>(
    buildRPCLink({
      fetch: (input, init) => fetch(input, init),
      baseURL: ctx.origin,
      headers: (options) => ({
        authorization: `Bearer ${String(Reflect.get(options.context, 'grower'))}`,
      }),
    }),
  );

  await client.sessions.list(undefined, { context });

  expect(ctx.seen.map((request) => request.authorization)).toStrictEqual(['Bearer pear']);
});

test.each([301, 302, 303, 307, 308])(
  'it rejects a %d redirect and sends the token to no other host',
  async (status) => {
    const ctx = setupTest();
    const other = setupTest();

    ctx.answer.respond = () =>
      new Response(null, { status, headers: { location: `${other.origin}/rpc/sessions/list` } });

    const client = createORPCClient<ContractClient>(
      buildRPCLink({
        fetch: (input, init) => fetch(input, init),
        baseURL: ctx.origin,
        headers: { authorization: 'Bearer seedling' },
      }),
    );

    const outcome = await client.sessions.list().catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(MalformedResponseError);
    expect(readErrorStatus(outcome)).toBe(status);
    expect(other.seen).toStrictEqual([]);
  },
);

test('it rejects a redirect that a browser hides behind status 0', async () => {
  const hidden = Object.defineProperties(new Response(null), {
    type: { value: 'opaqueredirect' },
    status: { value: 0 },
  });

  const sendHiddenRedirect = (): Promise<Response> => Promise.resolve(hidden);

  const client = createORPCClient<ContractClient>(
    buildRPCLink({ baseURL: 'https://nixie.example.test', fetch: sendHiddenRedirect }),
  );

  const outcome = await client.sessions.list().catch((error: unknown) => error);

  expect(outcome).toBeInstanceOf(MalformedResponseError);
  expect(outcome).toMatchObject({ message: 'nixie answered with a redirect' });
});

test('it asks its fetch to follow no redirect', async () => {
  const redirects: (string | undefined)[] = [];

  const sendRecorded = (_url: string, init: RequestInit): Promise<Response> => {
    redirects.push(init.redirect);

    return Promise.resolve(Response.json({ json: { sessions: [] } }));
  };

  const client = createORPCClient<ContractClient>(
    buildRPCLink({ baseURL: 'https://nixie.example.test', fetch: sendRecorded }),
  );

  await client.sessions.list();

  expect(redirects).toStrictEqual(['manual']);
});

test.each([
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
])('it names a plain-text %d as an undefined %s error', async (status, code) => {
  const ctx = setupTest();

  ctx.answer.respond = () => new Response('the client header is missing', { status });

  const client = createORPCClient<ContractClient>(
    buildRPCLink({ fetch: (input, init) => fetch(input, init), baseURL: ctx.origin }),
  );

  const outcome = await client.sessions.list().catch((error: unknown) => error);

  expect(outcome).toBeInstanceOf(ORPCError);
  expect(outcome).toMatchObject({ code, defined: false });
  expect(readErrorStatus(outcome)).toBe(status);
});
