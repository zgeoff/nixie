import { lstatSync } from 'node:fs';
import { createConnection } from 'node:net';

// taken when something listens at the path, and free when nothing is there, or a socket that nothing
// listens on.
export type SocketUse =
  | { readonly kind: 'taken' }
  | { readonly kind: 'free' }
  | { readonly kind: 'unknown'; readonly error: Error };

// Asks the kernel alone whether something listens at the path, so a frozen process counts too.
export async function readSocketUse(socketPath: string): Promise<SocketUse> {
  const error = await readConnectError(socketPath);

  if (error === null) {
    return { kind: 'taken' };
  }

  const code: unknown = Reflect.get(error, 'code');

  // Linux refuses a connection to a regular file too, and that file is somebody's to keep.
  const isStale =
    code === 'ECONNREFUSED' &&
    lstatSync(socketPath, { throwIfNoEntry: false })?.isSocket() !== false;

  return code === 'ENOENT' || isStale ? { kind: 'free' } : { kind: 'unknown', error };
}

// Null when the path takes a connection.
function readConnectError(socketPath: string): Promise<Error | null> {
  const answered = Promise.withResolvers<Error | null>();
  const socket = createConnection({ path: socketPath });

  socket.once('connect', () => {
    socket.destroy();
    answered.resolve(null);
  });

  socket.once('error', answered.resolve);

  return answered.promise;
}
