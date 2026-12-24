import { expect, test } from 'bun:test';
import { buildStubSockets } from './build-stub-sockets.ts';

test('it gives the page what the test sends, and the test what the page sends', () => {
  const sockets = buildStubSockets<'files.open'>();
  const socket = sockets.openSocket('files.open', { file: 'fle_bean' });
  const heard: unknown[] = [];

  socket.addEventListener('message', (event) => {
    heard.push(event.data);
  });

  socket.addEventListener('close', (event) => {
    heard.push(event.code);
  });

  socket.send('a robin');
  sockets.opened[0]?.push('a wren');
  sockets.opened[0]?.drop(1001);

  expect({ heard, opened: sockets.opened }).toStrictEqual({
    heard: ['a wren', 1001],
    opened: [
      expect.objectContaining({
        operation: 'files.open',
        input: { file: 'fle_bean' },
        sent: ['a robin'],
      }),
    ],
  });
});
