import { expect, test } from 'bun:test';
import { FILES_URL } from '../../drive/constants.ts';
import type { StandInRequest } from '../types.ts';
import { createStandInDrive } from './create-stand-in-drive.ts';

function setupTest() {
  const drive = createStandInDrive();
  const account = 'robin@library.example';

  return {
    drive,
    account,
    ask: async (request: Partial<Omit<StandInRequest, 'query'>>, query: object = {}) => {
      const found = drive.api({
        method: 'GET',
        address: FILES_URL,
        headers: new Headers(),
        body: '',
        account,
        ...request,
        query: new URLSearchParams({ ...query }),
      });

      const answer = await found?.answer();
      const body: unknown = await answer?.json();

      return { status: answer?.status, body };
    },
  };
}

test('it answers only the fields that a request names', async () => {
  const ctx = setupTest();

  ctx.drive.seed(ctx.account, { id: 'pears' });

  const usual = await ctx.ask({ address: `${FILES_URL}/pears` });

  const named = await ctx.ask(
    { address: `${FILES_URL}/pears` },
    { fields: 'id,shared,capabilities(canTrash)' },
  );

  expect(usual.body).toStrictEqual({
    kind: 'drive#file',
    id: 'pears',
    name: 'Notes',
    mimeType: 'text/plain',
  });

  expect(named.body).toStrictEqual({
    id: 'pears',
    shared: false,
    capabilities: { canTrash: true },
  });
});

test('it refuses to order a search of the content', async () => {
  const ctx = setupTest();

  const refused = await ctx.ask(
    {},
    // oxlint-disable-next-line id-length -- the name that Google gives the parameter
    { q: "fullText contains 'pears'", orderBy: 'modifiedTime desc' },
  );

  expect(refused.status).toBe(400);
});

test('it lists a file in a shared drive only for a request that reaches every drive', async () => {
  const ctx = setupTest();

  ctx.drive.seed(ctx.account, { id: 'rules', driveID: 'club' });

  const own = await ctx.ask({}, { fields: 'files(id)' });
  const every = await ctx.ask({}, { fields: 'files(id)', corpora: 'allDrives' });

  expect(own.body).toStrictEqual({ files: [] });
  expect(every.body).toStrictEqual({ files: [{ id: 'rules' }] });
});

test.each([
  { title: 'takes a property of 124 bytes', value: 'a'.repeat(119), status: 200 },
  { title: 'refuses a property of 125 bytes', value: 'a'.repeat(120), status: 400 },
])('it $title', async (row) => {
  const ctx = setupTest();

  const uploaded = await ctx.ask(
    {
      method: 'POST',
      address: 'https://www.googleapis.com/upload/drive/v3/files',
      headers: new Headers({ 'content-type': 'multipart/related; boundary=fence' }),
      body: [
        '--fence',
        'Content-Type: application/json',
        '',
        JSON.stringify({ name: 'Pears', appProperties: { nixie: row.value } }),
        '--fence',
        'Content-Type: text/plain',
        '',
        'Conference',
        '--fence--',
        '',
      ].join('\r\n'),
    },
    { uploadType: 'multipart' },
  );

  expect(uploaded.status).toBe(row.status);
});
