import { expect, test } from 'bun:test';
import { clientHeaderName } from '@heynixie/contract';
import { isRecord, toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createHTTPTransport } from '../create-http-transport.ts';
import { createLiveFeeds } from '../live/create-live-feeds.ts';
import { createCapabilityStandIn } from '../test-utils/create-capability-stand-in.ts';
import { createSessionStandIn } from '../test-utils/create-session-stand-in.ts';
import type { FilesPort } from '../types.ts';

interface UploadHeaders {
  readonly type: string;
  readonly length?: string;
}

function setupTest() {
  const sessions = createSessionStandIn();

  // The files the stand-in for the files service holds, each with the length its upload said.
  const stored = new Map<string, { name: string; bytes: Uint8Array<ArrayBuffer> }>();
  const expected = new Map<string, number>();

  const web: FilesPort = {
    operations: { upload: 'files.upload', open: 'files.open' },
    writeUpload: (fileID, upload) => {
      const isWhole = expected.get(fileID) === upload.bytes.length;

      if (!isWhole) {
        return Promise.resolve({ kind: 'not-what-it-said' });
      }

      stored.set(fileID, { name: upload.name, bytes: Uint8Array.from(upload.bytes) });

      return Promise.resolve({ kind: 'stored' });
    },
    readOpened: (fileID) => {
      const upload = stored.get(fileID);

      return upload === undefined
        ? Promise.resolve({ kind: 'missing' })
        : Promise.resolve({
            kind: 'read',
            file: { name: upload.name, mediaType: 'image/png' },
            bytes: upload.bytes,
          });
    },

    // The thumbnail of a stored file of 4 bytes is its last one. A longer file has none.
    readThumbnail: (fileID) => {
      const upload = stored.get(fileID);

      return upload?.bytes.length === 4
        ? Promise.resolve({
            kind: 'read',
            file: { name: upload.name, mediaType: 'image/webp' },
            bytes: upload.bytes.slice(3),
          })
        : Promise.resolve({ kind: 'no-thumbnail' });
    },
  };

  const you = createCapabilityStandIn({
    'files.upload': {
      listing: { description: 'Uploads.', input: {}, output: {}, refusal: null },
      run: (input) => {
        invariant(isRecord(input) && typeof input['bytes'] === 'number', 'an upload says its size');

        if (input['mediaType'] !== 'image/png') {
          return {
            kind: 'refused',
            actionID: 'action-1',
            refusal: { kind: 'wrong-type', types: ['image/png'] },
            sentence: 'nixie takes no file of this type.',
          };
        }

        expected.set(`file-${String(expected.size + 1)}`, input['bytes']);

        return {
          kind: 'done',
          actionID: 'action-1',
          value: { file: `file-${String(expected.size)}` },
        };
      },
    },
    'seeds.open': {
      listing: { description: 'Opens.', input: {}, output: {}, refusal: null },
      run: (input) =>
        isRecord(input) && input['seedID'] === 'bean'
          ? { kind: 'done', actionID: 'action-3', value: null }
          : {
              kind: 'refused',
              actionID: 'action-3',
              refusal: { kind: 'no-seed' },
              sentence: 'No such seed.',
            },
    },
    'files.open': {
      listing: { description: 'Opens.', input: {}, output: {}, refusal: null },
      run: (input) =>
        isRecord(input) && stored.has(String(input['file']))
          ? {
              kind: 'done',
              actionID: 'action-2',
              value: { name: 'bed "one".png', mediaType: 'image/png', bytes: 4 },
            }
          : {
              kind: 'refused',
              actionID: 'action-2',
              refusal: { kind: 'no-file' },
              sentence: 'No such file.',
            },
    },
  });

  const clock = createFakeClock({ startMs: 1000 });
  const actedOn: string[] = [];
  const openCapability = sessions.openOver(you);

  const transport = createHTTPTransport({
    listOffered: () => Promise.resolve(you.listOffered()),
    openCapability: (caller) => {
      const capability = openCapability(caller);
      const name = caller.kind === 'session' ? caller.sessionID : caller.kind;

      return {
        ...capability,
        actByName: (operation, input) => {
          actedOn.push(name);

          return capability.actByName(operation, input);
        },
      };
    },
    live: createLiveFeeds({ clock, ids: { uuid: () => 'feed-1' }, log: () => {} }),
    signIn: sessions,
    readHeadSeq: you.readHeadSeq,
    readCurrentPreviews: () => Promise.resolve([]),
    clock,
    sessionRecheckMs: 60_000,
    files: web,
    finishSignIn: () => Promise.resolve({ kind: 'refused', reason: 'not-found' }),
    connections: [],
    framePages: [],
    origin: null,
    downloads: {
      seeds: {
        operation: 'seeds.open',
        toInput: (id) => ({ seedID: id }),
        readOpened: (id) =>
          Promise.resolve({
            kind: 'read',
            file: { name: `${id}.json`, mediaType: 'application/json' },
            bytes: new TextEncoder().encode(`the bytes of ${id}`),
          }),
      },
    },
    log: () => {},
  });

  const signedIn = sessions.signIn();
  const headers = { [clientHeaderName]: 'test', authorization: `Bearer ${signedIn.token}` };

  return {
    sessions,
    stored,
    transport,
    acts: you.acts,
    actedOn,
    sessionID: signedIn.sessionID,
    upload: (bytes: Uint8Array | ReadableStream<Uint8Array>, init: UploadHeaders) => {
      const length = bytes instanceof Uint8Array ? String(bytes.length) : '0';

      return transport.answerRequest(
        new Request('http://nixie.test/rpc/files/?name=bed%20%22one%22.png', {
          method: 'POST',
          headers: {
            ...headers,
            'content-type': init.type,

            // A server sets the length a client sent; a Request built here has none of its own.
            'content-length': init.length ?? length,
          },
          body: bytes,
        }),
      );
    },
    download: (fileID: string) =>
      transport.answerRequest(
        new Request(`http://nixie.test/rpc/files/${fileID}`, { method: 'GET', headers }),
      ),
  };
}

test('it takes an upload whose bytes are as long as it said, and answers its file ID', async () => {
  const ctx = setupTest();

  const response = await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 200,
    body: { file: 'file-1' },
  });
});

test('it gives the name of an upload to the files service with its bytes, and to no action', async () => {
  const ctx = setupTest();

  await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });

  const opened = await ctx.download('file-1');

  expect({
    acts: ctx.acts,
    name: opened.headers.get('content-disposition'),
  }).toStrictEqual({
    acts: [
      {
        operation: 'files.upload',
        input: { mediaType: 'image/png', bytes: 4 },
        presence: null,
        once: null,
      },
      { operation: 'files.open', input: { file: 'file-1' }, presence: null, once: null },
    ],
    name: `attachment; filename*=UTF-8''bed%20%22one%22.png`,
  });
});

test('it refuses an upload that says no length with 411, before asking for any room', async () => {
  const ctx = setupTest();

  const response = await ctx.upload(Uint8Array.from([1, 2, 3, 4]), {
    type: 'image/png',
    length: '0',
  });

  expect({ status: response.status, acts: ctx.acts.length }).toStrictEqual({
    status: 411,
    acts: 0,
  });
});

test('it refuses an upload that files.upload refuses with 403 and the result', async () => {
  const ctx = setupTest();

  const response = await ctx.upload(Uint8Array.from([1, 2]), { type: 'text/html' });

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 403,
    body: {
      kind: 'refused',
      actionID: 'action-1',
      refusal: { kind: 'wrong-type', types: ['image/png'] },
      sentence: 'nixie takes no file of this type.',
    },
  });
});

test('it refuses bytes that the files service refuses with 422 and the reason', async () => {
  const ctx = setupTest();

  const response = await ctx.upload(Uint8Array.from([1, 2, 3, 4]), {
    type: 'image/png',
    length: '9',
  });

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 422,
    body: { kind: 'not-what-it-said' },
  });
});

test('it sends an opened file to download, never to run as a page, and keeps no copy', async () => {
  const ctx = setupTest();

  await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });

  const response = await ctx.download('file-1');
  const bytes = await response.bytes();

  expect({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    bytes: [...bytes],
  }).toStrictEqual({
    status: 200,
    headers: {
      'content-type': 'image/png',
      'content-disposition': `attachment; filename*=UTF-8''bed%20%22one%22.png`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
    bytes: [1, 2, 3, 4],
  });
});

test("it sends a feature's own download once the operation it names is done", async () => {
  const ctx = setupTest();

  const response = await ctx.download('seeds/bean');
  const refused = await ctx.download('seeds/pea');
  const unknown = await ctx.download('weeds/bean');
  const text = await response.text();

  expect({
    text,
    status: response.status,
    name: response.headers.get('content-disposition'),
    refused: refused.status,
    unknown: unknown.status,
  }).toStrictEqual({
    text: 'the bytes of bean',
    status: 200,
    name: "attachment; filename*=UTF-8''bean.json",
    refused: 403,
    unknown: 404,
  });
});

test.each(['constructor', '__proto__', 'toString'])(
  'it finds no download by the name %s, which every object has',
  async (name) => {
    const ctx = setupTest();

    const response = await ctx.download(`${name}/bean`);

    expect({ status: response.status, acts: ctx.acts }).toStrictEqual({ status: 404, acts: [] });
  },
);

test('it refuses a file that files.open refuses with 403', async () => {
  const ctx = setupTest();

  const response = await ctx.download('file-9');

  expect(response.status).toBe(403);
});

test('it takes an upload and opens a file on the capability of the session that asks', async () => {
  const ctx = setupTest();

  await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });
  await ctx.download('file-1');

  expect(ctx.actedOn).toStrictEqual([ctx.sessionID, ctx.sessionID]);
});

test('it serves a thumbnail as a WebP when the request asks for that size', async () => {
  const ctx = setupTest();

  await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });

  const response = await ctx.download('file-1?size=thumbnail');
  const bytes = await response.bytes();

  expect({
    status: response.status,
    type: response.headers.get('content-type'),
    bytes: [...bytes],
  }).toStrictEqual({ status: 200, type: 'image/webp', bytes: [4] });
});

test('it answers 404 for the thumbnail of a file that has none', async () => {
  const ctx = setupTest();

  await ctx.upload(Uint8Array.from([1, 2, 3, 4, 5]), { type: 'image/png' });

  const response = await ctx.download('file-1?size=thumbnail');

  expect(response.status).toBe(404);
});

test('it stores nothing of an upload whose session is signed out while its bytes come', async () => {
  const ctx = setupTest();

  const body = new ReadableStream<Uint8Array>(
    {
      pull: (controller) => {
        ctx.sessions.revoke(ctx.sessionID);
        controller.enqueue(Uint8Array.from([1, 2, 3, 4]));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );

  const response = await ctx.upload(body, { type: 'image/png', length: '4' });

  expect({ status: response.status, stored: ctx.stored.size }).toStrictEqual({
    status: 401,
    stored: 0,
  });
});

test('it sends no byte of a file whose session is signed out while it is opened', async () => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: Uint8Array.from([1, 2, 3, 4]) });
  ctx.sessions.revokeAfterNextCheck(ctx.sessionID);

  const response = await ctx.download('file-1');
  const bytes = await response.bytes();

  expect({ isOk: response.ok, hasFile: Bun.deepEquals([...bytes], [1, 2, 3, 4]) }).toStrictEqual({
    isOk: false,
    hasFile: false,
  });
});

test('it stops the bytes of a file that have not gone once its session is signed out', async () => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: new Uint8Array(150_000) });

  const response = await ctx.download('file-1');

  invariant(response.body !== null, 'an opened file has a body');

  const reader = response.body.getReader();

  const first: { value?: Uint8Array | undefined } = await reader.read();

  ctx.sessions.revoke(ctx.sessionID);

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });

  const second = await toSettledResult(reader.read());

  expect({ firstBytes: first.value?.byteLength, second: second.status }).toStrictEqual({
    firstBytes: 65_536,
    second: 'rejected',
  });
});

test('it leaves no wait behind for a file that was sent or refused', async () => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: Uint8Array.from([1, 2, 3, 4]) });

  const sent = await ctx.download('file-1');

  await sent.bytes();
  await ctx.download('file-9');

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });
});

test.each([
  { who: 'a stranger', token: 'token-never', status: 401 },
  { who: 'a reader', token: 'reader-token', status: 403 },
])('it refuses a file to $who with $status, and runs nothing', async (row) => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: Uint8Array.from([1, 2, 3, 4]) });

  const response = await ctx.transport.answerRequest(
    new Request('http://nixie.test/rpc/files/file-1', {
      headers: { [clientHeaderName]: 'test', authorization: `Bearer ${row.token}` },
    }),
  );

  expect({ status: response.status, acts: ctx.acts }).toStrictEqual({
    status: row.status,
    acts: [],
  });
});

test('it refuses a file and an upload to a locked browser with 423, and runs nothing', async () => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: Uint8Array.from([1, 2, 3, 4]) });
  ctx.sessions.lock(ctx.sessionID);

  const opened = await ctx.download('file-1');
  const uploaded = await ctx.upload(Uint8Array.from([1]), { type: 'image/png' });

  expect({ opened: opened.status, uploaded: uploaded.status, acts: ctx.acts }).toStrictEqual({
    opened: 423,
    uploaded: 423,
    acts: [],
  });
});

test('it sends no byte of a file whose browser is locked while it is opened', async () => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: Uint8Array.from([1, 2, 3, 4]) });
  ctx.sessions.lockAfterNextCheck(ctx.sessionID);

  const response = await ctx.download('file-1');
  const bytes = await response.bytes();

  expect({ status: response.status, sent: bytes.byteLength }).toStrictEqual({
    status: 423,
    sent: 0,
  });
});

test('it stops the bytes of a file that have not gone once its browser is locked', async () => {
  const ctx = setupTest();

  ctx.stored.set('file-1', { name: 'bed.png', bytes: new Uint8Array(150_000) });

  const response = await ctx.download('file-1');

  invariant(response.body !== null, 'an opened file has a body');

  const reader = response.body.getReader();

  await reader.read();

  ctx.sessions.lock(ctx.sessionID, 'idle');

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });

  const second = await toSettledResult(reader.read());

  expect(second.status).toBe('rejected');
});
