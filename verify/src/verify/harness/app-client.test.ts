import { expect, test } from 'bun:test';
import { createAppClient } from './app-client.ts';

async function setupTest() {
  const state = { enrolments: 0, status: 401, follows: new Array<string>(), accepted: 'Bearer 2' };

  const answerRequest = async (url: string, init: RequestInit) => {
    const request = new Request(url, init);
    const path = new URL(request.url).pathname;

    if (path.endsWith('/follow')) {
      const body = await request.text();

      state.follows.push(body);
    }

    if (path.endsWith('/enrol')) {
      state.enrolments += 1;

      return Response.json({ json: { token: String(state.enrolments) } });
    }

    if (request.headers.get('authorization') !== state.accepted) {
      return new Response(null, { status: state.status });
    }

    if (path.endsWith('/follow')) {
      return new Response('event: close\ndata: {}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    }

    return Response.json({ json: { kind: 'done', value: [{ deviceName: 'Tablet' }] } });
  };

  const app = await createAppClient(
    'http://localhost',
    () => Promise.resolve('sample'),
    answerRequest,
  );

  return { app, state };
}

test('it shares one new enrolment across a refused follow and sign-in check', async () => {
  const ctx = await setupTest();

  const events = ctx.app.followEvents(17, new AbortController().signal);

  const results = await Promise.all([events.next(), ctx.app.readDeviceNames()]);

  expect({ results, ...ctx.state }).toStrictEqual({
    accepted: 'Bearer 2',
    status: 401,
    follows: ['{"json":{"afterSeq":17}}', '{"json":{"afterSeq":17}}'],
    results: [{ done: true, value: undefined }, ['Tablet']],
    enrolments: 2,
  });
});

test('it keeps the session on a service failure', async () => {
  const ctx = await setupTest();

  ctx.state.status = 503;

  await expect(ctx.app.readDeviceNames()).rejects.toThrow();

  expect(ctx.state.enrolments).toBe(1);
});

test('it reports a second refusal without enrolling again for the same read', async () => {
  const ctx = await setupTest();

  ctx.state.accepted = 'Bearer 3';

  await expect(ctx.app.readDeviceNames()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

  expect(ctx.state.enrolments).toBe(2);
});
