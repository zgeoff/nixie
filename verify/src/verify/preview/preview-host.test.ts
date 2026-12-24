import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { previewHost } from './preview-host.ts';

// A preview that answers the control routes with what each test queues for them, in order.
function setupTest() {
  const asked: { path: string; header: string | null; body: unknown }[] = [];
  const answers: unknown[] = [];

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      asked.push({
        path: new URL(request.url).pathname,
        header: request.headers.get('x-nixie-verify'),
        body: await request.json(),
      });

      const answer = answers.shift();

      return answer === undefined ? new Response(null, { status: 502 }) : Response.json(answer);
    },
  });

  onTestFinished(() => server.stop(true));

  return { asked, answers, server, origin: server.url.origin };
}

test('#run sends the script of the database client to the preview', async () => {
  const ctx = setupTest();

  ctx.answers.push({ exitCode: 0, stdout: '[{"beds":3}]', stderr: '' });

  const ran = await previewHost.run({
    argv: ['preview-sqlite3', ctx.origin, '-json', 'nixie.db'],
    access: 'read-write',
    stdin: 'select 3 as beds;',
  });

  expect({ ran, asked: ctx.asked }).toStrictEqual({
    ran: { exitCode: 0, stdout: '[{"beds":3}]', stderr: '' },
    asked: [{ path: '/control/query', header: '1', body: { script: 'select 3 as beds;' } }],
  });
});

test('#run refuses every other command', async () => {
  const ctx = setupTest();
  const ran = previewHost.run({ argv: ['rm', ctx.origin], access: 'read-write' });

  await expect(ran).rejects.toMatchObject({ code: 'usage' });

  expect(ctx.asked).toStrictEqual([]);
});

test('#run keeps the address out of the error when the preview does not answer', async () => {
  const ctx = setupTest();

  await ctx.server.stop(true);

  const ran = previewHost.run({
    argv: ['preview-sqlite3', ctx.origin],
    access: 'read-write',
    stdin: 'select 1;',
  });

  await expect(ran).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview did not answer the query',
  });
});

test('#run follows no redirect away from the preview', async () => {
  const ctx = setupTest();

  const redirecting = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => Response.redirect(new URL('/control/query', ctx.origin).href, 307),
  });

  onTestFinished(() => redirecting.stop(true));

  const ran = previewHost.run({
    argv: ['preview-sqlite3', redirecting.url.origin],
    access: 'read-write',
    stdin: 'select 1;',
  });

  await expect(ran).rejects.toMatchObject({ code: 'environment' });

  expect(ctx.asked).toStrictEqual([]);
});

test('#follow hands on each line, and asks for the lines after them next', async () => {
  const ctx = setupTest();
  const lines: string[] = [];

  const stopped = new AbortController();

  ctx.answers.push(
    { start: 'fern', after: 2, lines: ['the kettle is on', 'the tea is poured'] },
    { start: 'fern', after: 3, lines: ['the cup is empty'] },
  );

  const followed = previewHost.follow({
    argv: ['preview-log', ctx.origin],
    access: 'read-write',
    signal: stopped.signal,
    onLine: (line) => {
      lines.push(line);
    },
  });

  await waitFor(() => {
    expect(lines).toStrictEqual(['the kettle is on', 'the tea is poured', 'the cup is empty']);
  });

  stopped.abort();

  await followed;

  expect(ctx.asked.slice(0, 2).map((request) => request.body)).toStrictEqual([
    { start: '', after: 0 },
    { start: 'fern', after: 2 },
  ]);
});
