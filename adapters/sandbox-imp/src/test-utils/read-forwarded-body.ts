import type { TestGuest } from '@impz/testing';

// The body a GET from the guest to the port gets through its reverse forward, or null when nothing
// listens there. The test guest gives a connection and speaks no HTTP on it.
export async function readForwardedBody(
  guest: TestGuest,
  guestPort: number,
): Promise<string | null> {
  const [connected] = await Promise.allSettled([guest.connect(guestPort)]);

  if (connected.status === 'rejected') {
    return null;
  }

  const stream = connected.value;
  const chunks: Uint8Array[] = [];
  const ended = Promise.withResolvers<void>();

  stream.on('data', (chunk: Uint8Array) => {
    chunks.push(chunk);
  });

  stream.once('end', ended.resolve);
  stream.once('close', ended.resolve);
  stream.on('error', ended.resolve);
  stream.write('GET / HTTP/1.1\r\nHost: guest\r\nConnection: close\r\n\r\n');

  await ended.promise;

  stream.destroy();

  const response = new TextDecoder().decode(Buffer.concat(chunks));

  return response.slice(response.indexOf('\r\n\r\n') + 4);
}
