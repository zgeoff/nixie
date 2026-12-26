import { expect, onTestFinished, test } from 'bun:test';
import { readRawPath } from './read-raw-path.ts';

test('it sends a climbing path as it is, and returns the answer whole', async () => {
  const lines: string[] = [];

  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (socket, bytes) => {
        lines.push(bytes.toString().split('\r\n')[0] ?? '');
        socket.end('HTTP/1.1 200 OK\r\n\r\npeas');
      },
    },
  });

  onTestFinished(() => {
    server.stop(true);
  });

  const answer = await readRawPath(server.port, '/a/../b');

  expect({ lines, answer }).toStrictEqual({
    lines: ['GET /a/../b HTTP/1.1'],
    answer: 'HTTP/1.1 200 OK\r\n\r\npeas',
  });
});
