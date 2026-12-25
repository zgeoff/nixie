import { expect, onTestFinished, test } from 'bun:test';
import { openLocalSocket } from './open-local-socket.ts';

function setupTest() {
  const server = Bun.serve<{ readonly fruit: string }>({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, serving) => {
      const fruit = request.headers.get('x-fruit');

      if (fruit === null) {
        return Response.redirect('/elsewhere', 307);
      }

      return serving.upgrade(request, { data: { fruit } }) ? undefined : new Response(null);
    },
    websocket: {
      message: (socket, message) => {
        socket.send(`${socket.data.fruit} ${String(message)}`);
        socket.close();
      },
    },
  });

  onTestFinished(() => server.stop(true));

  const work = new AbortController();

  return {
    work,
    open: (headers: Headers) => openLocalSocket(server.url, { headers, signal: work.signal }),
  };
}

test('it sends its headers with the opening, and gives what comes until the other side closes', async () => {
  const ctx = setupTest();

  const socket = await ctx.open(new Headers({ 'x-fruit': 'plum' }));

  socket.send('ripe');

  const received = await Array.fromAsync(socket.messages);

  expect(received).toStrictEqual(['plum ripe']);
});

test('it opens nothing on a redirect', async () => {
  const ctx = setupTest();

  await expect(ctx.open(new Headers())).rejects.toThrow('the socket closed');
});

test('it closes once the work ends', async () => {
  const ctx = setupTest();

  const socket = await ctx.open(new Headers({ 'x-fruit': 'plum' }));

  ctx.work.abort();

  const received = await Array.fromAsync(socket.messages);

  expect(received).toStrictEqual([]);
});
