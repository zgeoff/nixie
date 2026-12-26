import { expect, test } from 'bun:test';
import { Duplex } from 'node:stream';
import { readForwardedBody } from './read-forwarded-body.ts';

test('it returns the body of the response that the connection sends back', async () => {
  const connection = new Duplex({
    read: () => {},
    write: (_chunk, _encoding, done) => {
      connection.push('HTTP/1.1 200 OK\r\ncontent-length: 5\r\n\r\nbeans', 'utf8');
      connection.destroy();

      done();
    },
  });

  const body = await readForwardedBody({ connect: () => Promise.resolve(connection) }, 4100);

  expect(body).toBe('beans');
});

test('it returns null when nothing listens on the port', async () => {
  const body = await readForwardedBody(
    { connect: () => Promise.reject(new Error('no reverse forward listens')) },
    4100,
  );

  expect(body).toBeNull();
});
