import { expect, onTestFinished, test } from 'bun:test';
import { askProxy } from './ask-proxy.ts';

test('it returns every byte sent back until the connection closes', async () => {
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (socket, chunk) => {
        socket.write(`heard ${chunk.toString('utf8')}`);
        socket.end(', goodbye');
      },
    },
  });

  onTestFinished(() => {
    server.stop(true);
  });

  const reply = await askProxy(server.port, 'hello');

  expect(reply).toBe('heard hello, goodbye');
});
