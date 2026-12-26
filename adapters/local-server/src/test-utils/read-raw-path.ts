import { createConnection } from 'node:net';

// The whole answer to a request whose path and host go out exactly as given, where fetch would
// resolve the one and refuse the other. The server listens on a port of this machine, or on a socket
// at a path.
export function readRawPath(
  address: number | string,
  path: string,
  host = 'nixie.test',
): Promise<string> {
  const answered = Promise.withResolvers<string>();
  const chunks: string[] = [];

  const target =
    typeof address === 'number' ? { host: '127.0.0.1', port: address } : { path: address };

  const socket = createConnection(target);

  socket.on('data', (chunk) => {
    chunks.push(chunk.toString());
  });

  socket.once('error', answered.reject);

  socket.once('close', () => {
    answered.resolve(chunks.join(''));
  });

  socket.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);

  return answered.promise;
}
