import { createConnection } from 'node:net';

// Tries to connect, and returns connected or the code of the refusal.
export function connectToPort(host: string, port: number): Promise<string> {
  const answered = Promise.withResolvers<string>();
  const socket = createConnection({ host, port });

  socket.once('connect', () => {
    socket.destroy();
    answered.resolve('connected');
  });

  socket.once('error', (error) => {
    answered.resolve(String(Reflect.get(error, 'code')));
  });

  return answered.promise;
}
