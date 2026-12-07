import { createServer, type Server } from 'node:net';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Storage } from '@earendil-works/pi-durable';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';

export interface StorageRequest {
  readonly id: number;
  readonly method: string;
  readonly args: readonly unknown[];
}

export type StorageResponse =
  | { readonly id: number; readonly ok: true; readonly value: unknown }
  | { readonly id: number; readonly ok: false; readonly name: string; readonly message: string };

export interface StorageServer {
  readonly server: Server;
  readonly stop: () => Promise<void>;
}

// The host's side of the store: it answers each storage call a guest sends over the socket. A guest
// names a storage method and its arguments, and never sends SQL.
export function serveStorage(storage: Storage, socketPath: string): Promise<StorageServer> {
  const server = createServer((socket) => {
    const read = makeFrameReader((frame) => {
      const request = frame as StorageRequest;

      answerCall(storage, request).then(
        (value) => writeFrame(socket, { id: request.id, ok: true, value } satisfies StorageResponse),
        (error: unknown) =>
          writeFrame(socket, {
            id: request.id,
            ok: false,
            name: error instanceof Error ? error.name : 'Error',
            message: error instanceof Error ? error.message : String(error),
          } satisfies StorageResponse),
      );
    });

    socket.on('data', read);
    socket.on('error', () => socket.destroy());
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      resolve({
        server,
        stop: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

const contextMethods = new Set([
  'conversation',
  'scanConversations',
  'entry',
  'findLatestHeadMarker',
  'scanEntries',
  'task',
  'scanTasks',
  'submission',
  'scanSubmissions',
  'submissionByRequest',
  'findDocument',
  'document',
  'scanDocuments',
]);

async function answerCall(storage: Storage, request: StorageRequest): Promise<unknown> {
  if (request.method === 'commit') {
    const receipts: [number, unknown][] = [];
    const [batches] = request.args as [Parameters<Storage['commit']>[0]];
    const result = await storage.commit(
      batches,
      (index, seq) => {
        receipts.push([index, seq]);
      },
      BACKGROUND_CONTEXT,
    );

    return { result, receipts };
  }

  if (request.method === 'mintId') {
    return await storage.mintId();
  }

  if (request.method === 'close') {
    return await storage.close(BACKGROUND_CONTEXT);
  }

  if (contextMethods.has(request.method)) {
    const method = Reflect.get(storage, request.method) as (...args: unknown[]) => Promise<unknown>;

    return await method.call(storage, ...request.args, BACKGROUND_CONTEXT);
  }

  throw new Error(`no storage method named ${request.method}`);
}
