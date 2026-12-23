import { expect, test } from 'bun:test';
import { clientHeaderName } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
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

async function setupTest() {
  const sessions = createSessionStandIn();

  // The files the stand-in for the files service holds, each with the length its upload said.
  const stored = new Map<string, Uint8Array<ArrayBuffer>>();
  const expected = new Map<string, number>();

  const web: FilesPort = {
    writeUpload: (fileID, bytes) => {
      const isWhole = expected.get(fileID) === bytes.length;

      if (!isWhole) {
        return Promise.resolve({ kind: 'not-what-it-said' });
      }

      stored.set(fileID, Uint8Array.from(bytes));

      return Promise.resolve({ kind: 'stored' });
    },
    readOpened: (fileID) => {
      const bytes = stored.get(fileID);

      return bytes === undefined
        ? Promise.resolve({ kind: 'missing' })
        : Promise.resolve({ kind: 'read', bytes });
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

  const transport = createHTTPTransport({
    openCapability: (caller) => ({
      ...you,
      actByName: (name, input) => {
        actedOn.push(caller.sessionID);

        return you.actByName(name, input);
      },
    }),
    live: createLiveFeeds({ clock, ids: { uuid: () => 'feed-1' }, printFailure: () => {} }),
    actor: { id: 'actor-you', label: 'you' },
    signedIn: sessions,
    readHeadSeq: you.readHeadSeq,
    readCurrentPreviews: () => Promise.resolve([]),
    verifyPresence: null,
    clock,
    sessionRecheckMs: 60_000,
    files: web,
    printFailure: () => {},
  });

  sessions.issueCode('code-1');

  const enrolled = await sessions.enrol({
    clientActionID: 'enrol-1',
    code: 'code-1',
    deviceName: 'Laptop',
  });

  invariant(enrolled.kind === 'enrolled', 'the stand-in enrols');

  const headers = { [clientHeaderName]: 'test', authorization: `Bearer ${enrolled.token}` };

  return {
    acts: you.acts,
    actedOn,
    sessionID: enrolled.sessionID,
    upload: (bytes: Uint8Array, init: UploadHeaders) =>
      transport.answerRequest(
        new Request('http://nixie.test/rpc/files/?name=bed.png', {
          method: 'POST',
          headers: {
            ...headers,
            'content-type': init.type,

            // A server sets the length a client sent; a Request built here has none of its own.
            'content-length': init.length ?? String(bytes.length),
          },
          body: bytes,
        }),
      ),
    download: (fileID: string) =>
      transport.answerRequest(
        new Request(`http://nixie.test/rpc/files/${fileID}`, { method: 'GET', headers }),
      ),
  };
}

test('it takes an upload whose bytes are as long as it said, and answers its file ID', async () => {
  const ctx = await setupTest();
  const response = await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 200,
    body: { file: 'file-1' },
  });
});

test('it refuses an upload that says no length with 411, before asking for any room', async () => {
  const ctx = await setupTest();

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
  const ctx = await setupTest();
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
  const ctx = await setupTest();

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
  const ctx = await setupTest();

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

test('it refuses a file that files.open refuses with 403', async () => {
  const ctx = await setupTest();
  const response = await ctx.download('file-9');

  expect(response.status).toBe(403);
});

test('it takes an upload and opens a file on the capability of the session that asks', async () => {
  const ctx = await setupTest();

  await ctx.upload(Uint8Array.from([1, 2, 3, 4]), { type: 'image/png' });
  await ctx.download('file-1');

  expect(ctx.actedOn).toStrictEqual([ctx.sessionID, ctx.sessionID]);
});
