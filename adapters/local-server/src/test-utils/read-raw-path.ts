import { createConnection } from 'node:net';

// The whole answer to a request whose path goes out exactly as given, where fetch would resolve it.
export function readRawPath(port: number, path: string): Promise<string> {
  const answered = Promise.withResolvers<string>();
  const chunks: string[] = [];
  const socket = createConnection({ host: '127.0.0.1', port });

  socket.on('data', (chunk) => {
    chunks.push(chunk.toString());
  });

  socket.once('error', answered.reject);

  socket.once('close', () => {
    answered.resolve(chunks.join(''));
  });

  socket.write(`GET ${path} HTTP/1.1\r\nHost: nixie.test\r\nConnection: close\r\n\r\n`);

  return answered.promise;
}
