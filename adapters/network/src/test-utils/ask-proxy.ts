import { connect } from 'node:net';

// Writes raw bytes to a proxy, and returns all it sends back until the connection closes.
export function askProxy(port: number, request: string | Uint8Array): Promise<string> {
  const answered = Promise.withResolvers<string>();
  const socket = connect({ host: '127.0.0.1', port });
  let text = '';

  socket.on('data', (chunk) => {
    text += chunk.toString('utf8');
  });

  socket.once('error', answered.reject);

  socket.once('close', () => {
    answered.resolve(text);
  });

  socket.write(request);

  return answered.promise;
}
