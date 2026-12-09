import { connect } from 'node:net';
import { type Storage, StorageRequestError } from '@earendil-works/pi-durable';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import type { HostRequest, HostResponse } from './types.ts';

export interface HostConnection {
  readonly storage: Storage;
  // a call to the host that is not a storage call, such as a tool run
  readonly call: <T>(method: string, args: readonly unknown[]) => Promise<T>;
}

interface PendingCall {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

// The guest's side of the socket: a storage whose every call crosses to the host, and a plain call
// for the host's tools. A lost connection rejects each call in flight.
export async function connectHost(socketPath: string): Promise<HostConnection> {
  const socket = connect(socketPath);
  const pending = new Map<number, PendingCall>();
  let nextID = 1;
  let lost: Error | undefined;

  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });

  socket.on(
    'data',
    makeFrameReader((frame) => {
      const response = frame as HostResponse;
      const call = pending.get(response.id);
      pending.delete(response.id);

      if (response.ok) {
        call?.resolve(response.value);
      } else if (response.name === 'StorageRequestError') {
        call?.reject(new StorageRequestError(response.message));
      } else {
        call?.reject(new Error(response.message));
      }
    }),
  );

  function loseConnection(): void {
    lost ??= new Error('the connection to the host was lost');

    for (const call of pending.values()) {
      call.reject(lost);
    }

    pending.clear();
  }

  socket.on('error', loseConnection);
  socket.on('close', loseConnection);

  function call<T>(method: string, args: readonly unknown[]): Promise<T> {
    if (lost !== undefined) {
      return Promise.reject(lost);
    }

    const id = nextID;
    nextID += 1;

    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      writeFrame(socket, { id, method, args } satisfies HostRequest);
    });
  }

  const storage: Storage = {
    async commit(batches, receive) {
      const reply = await call<{
        result: Awaited<ReturnType<Storage['commit']>>;
        receipts: [number, Parameters<Parameters<Storage['commit']>[1]>[1]][];
      }>('commit', [batches]);

      for (const [index, seq] of reply.receipts) {
        receive(index, seq);
      }

      return reply.result;
    },
    mintId: () => call('mintId', []),
    conversation: (id) => call('conversation', [id]),
    scanConversations: (query, limit, cursor) => call('scanConversations', [query, limit, cursor]),
    entry: (...args: unknown[]) => call('entry', args.slice(0, -1)),
    findLatestHeadMarker: (conversationID, entryID) => call('findLatestHeadMarker', [conversationID, entryID]),
    scanEntries: (query, limit, cursor) => call('scanEntries', [query, limit, cursor]),
    task: (id) => call('task', [id]),
    scanTasks: (query, limit, cursor) => call('scanTasks', [query, limit, cursor]),
    submission: (id) => call('submission', [id]),
    scanSubmissions: (query, limit, cursor) => call('scanSubmissions', [query, limit, cursor]),
    submissionByRequest: (conversationID, requestID) => call('submissionByRequest', [conversationID, requestID]),
    findDocument: (address, at) => call('findDocument', [address, at]),
    document: (id, at) => call('document', [id, at]),
    scanDocuments: (query, limit, cursor) => call('scanDocuments', [query, limit, cursor]),
    async close() {
      if (lost === undefined) {
        await call('close', []);
        lost = new Error('the storage is closed');
        socket.end();
      }
    },
  };

  return { storage, call };
}
