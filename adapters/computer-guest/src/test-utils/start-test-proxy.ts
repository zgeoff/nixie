import type { Socket } from 'node:net';
import { connect, createServer } from 'node:net';
import { registerTestCleanup } from '@zgeoff/testing';
import { z } from 'zod';

const scannedSchema = z.object({ url: z.string(), headers: z.string(), body: z.string() });

export type ScannedRequest = z.infer<typeof scannedSchema>;

export type ScanAnswer = string | null | { readonly drop: 'headers' | 'body' };

export interface TestProxy {
  readonly port: number;

  // each request that the scan was asked about, in order, without the browser's own icon requests
  readonly scanned: ScannedRequest[];

  // each host that a tunnel was opened to, and each address asked for in plain
  readonly opened: string[];
}

// The proxy that the browser leaves by: a tunnel to any name reaches the port it names on this
// machine, and a scan answers what the test decides.
export async function startTestProxy(
  readRule: (request: ScannedRequest) => ScanAnswer | Promise<ScanAnswer> = readNoRule,
): Promise<TestProxy> {
  const scanned: ScannedRequest[] = [];
  const opened: string[] = [];

  const answerScan = async (socket: Socket, body: string): Promise<void> => {
    const request = scannedSchema.parse(JSON.parse(body));

    if (!request.url.endsWith('/favicon.ico')) {
      scanned.push(request);
    }

    const rule = await readRule(request);

    if (rule !== null && typeof rule === 'object') {
      if (rule.drop === 'body') {
        socket.end('HTTP/1.1 200 OK\r\nContent-Length: 13\r\n\r\n{"rule":');
      } else {
        socket.destroy();
      }

      return;
    }

    const answer = JSON.stringify({ rule });

    socket.end(
      `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${String(Buffer.byteLength(answer))}\r\nConnection: close\r\n\r\n${answer}`,
    );
  };

  const openTunnel = (socket: Socket, target: string): void => {
    opened.push(target);

    const site = connect({ host: '127.0.0.1', port: Number(target.split(':')[1]) }, () => {
      socket.write('HTTP/1.1 200 OK\r\n\r\n');
      socket.pipe(site);
      site.pipe(socket);
    });

    joinEnds(socket, site);
  };

  const forwardPlain = (socket: Socket, head: string, held: Buffer): void => {
    const [method = '', target = ''] = head.split(' ');

    const url = new URL(target);

    opened.push(target);

    const site = connect({ host: '127.0.0.1', port: Number(url.port) }, () => {
      const path = `${url.pathname}${url.search}`;
      const line = Buffer.from(`${method} ${target}`);

      site.write(Buffer.concat([Buffer.from(`${method} ${path}`), held.subarray(line.length)]));
      socket.pipe(site);
      site.pipe(socket);
    });

    joinEnds(socket, site);
  };

  const sockets = new Set<Socket>();

  const server = createServer((socket) => {
    sockets.add(socket);

    socket.once('close', () => {
      sockets.delete(socket);
    });

    const chunks: Buffer[] = [];

    const readMore = (chunk: Buffer): void => {
      chunks.push(chunk);

      const held = Buffer.concat(chunks);
      const headEnd = held.indexOf('\r\n\r\n');

      if (headEnd === -1) {
        return;
      }

      const head = held.subarray(0, headEnd).toString('latin1');
      const body = held.subarray(headEnd + 4);

      if (head.startsWith('CONNECT ')) {
        socket.off('data', readMore);

        openTunnel(socket, head.split(' ')[1] ?? '');

        return;
      }

      if (!head.startsWith('POST /scan ')) {
        socket.off('data', readMore);

        forwardPlain(socket, head, held);

        return;
      }

      if (
        body.byteLength >= Number(/content-length: (?<bytes>\d+)/iu.exec(head)?.groups?.['bytes'])
      ) {
        socket.off('data', readMore);
        void answerScan(socket, body.toString('utf8'));
      }
    };

    socket.on('data', readMore);
    socket.on('error', () => {});
  });

  const listening = Promise.withResolvers<void>();

  server.once('error', listening.reject);
  server.listen(0, '127.0.0.1', listening.resolve);

  registerTestCleanup(async () => {
    for (const socket of sockets) {
      socket.destroy();
    }

    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error === undefined) {
            resolve();
          } else {
            reject(error);
          }
        });
      });
    }
  });

  await listening.promise;

  server.off('error', listening.reject);

  const address = server.address();

  return {
    port: address !== null && typeof address === 'object' ? address.port : 0,
    scanned,
    opened,
  };
}

function readNoRule(): null {
  return null;
}

function joinEnds(one: Socket, other: Socket): void {
  const stop = () => {
    one.destroy();
    other.destroy();
  };

  one.on('error', stop);
  other.on('error', stop);
  one.on('close', stop);
  other.on('close', stop);
}
