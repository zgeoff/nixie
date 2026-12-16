import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { network } from '@heynixie/mock-server';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import { resolveDefinitionsExport } from './resolve-definitions-export';

function setupTest() {
  return {
    appConfig: {
      definitions: {
        source: { kind: 'path', path: '/srv/definitions' },
        probeIntervalMs: 300_000,
        export: {
          repository: 'harbour/definitions',
          base: 'main',
          apiURL: 'https://api.github.com',
          app: { clientID: 'Iv1.harbour', installationID: 4242 },
          title: null,
          message: null,
        },
      },
      agent: { names: [] },
      owner: { name: 'your human' },
    } as const,
  };
}

test('it resolves no export when the configuration names no definitions repo', () => {
  expect(
    resolveDefinitionsExport(
      {
        definitions: {
          source: { kind: 'path', path: '/srv/definitions' },
          probeIntervalMs: 300_000,
        },
        agent: { names: [] },
        owner: { name: 'your human' },
      },
      { token: 'export-token', appKey: null },
      createFakeClock(),
    ),
  ).toBeNull();
});

test('it resolves the definitions repo with its token, and no templates or names when none are set', () => {
  expect(
    resolveDefinitionsExport(
      {
        definitions: {
          source: { kind: 'path', path: '/srv/definitions' },
          probeIntervalMs: 300_000,
          export: {
            repository: 'harbour/definitions',
            base: 'main',
            apiURL: 'https://api.github.com',
            app: null,
            title: null,
            message: null,
          },
        },
        agent: { names: [] },
        owner: { name: 'your human' },
      },
      { token: 'export-token', appKey: null },
      createFakeClock(),
    ),
  ).toStrictEqual({
    repo: {
      repository: 'harbour/definitions',
      base: 'main',
      apiURL: 'https://api.github.com',
      readToken: expect.any(Function),
    },
    text: { title: null, message: null, agentName: null, ownerName: 'your human' },
  });
});

test("it resolves GitHub's API URL when the configuration names none", () => {
  const ctx = setupTest();

  expect(
    resolveDefinitionsExport(
      {
        ...ctx.appConfig,
        definitions: {
          ...ctx.appConfig.definitions,
          export: { ...ctx.appConfig.definitions.export, apiURL: null, app: null },
        },
      },
      { token: 'export-token', appKey: null },
      createFakeClock(),
    ),
  ).toStrictEqual({
    repo: {
      repository: 'harbour/definitions',
      base: 'main',
      apiURL: 'https://api.github.com',
      readToken: expect.any(Function),
    },
    text: { title: null, message: null, agentName: null, ownerName: 'your human' },
  });
});

test('it resolves the API URL the configuration names', () => {
  const ctx = setupTest();

  expect(
    resolveDefinitionsExport(
      {
        ...ctx.appConfig,
        definitions: {
          ...ctx.appConfig.definitions,
          export: {
            ...ctx.appConfig.definitions.export,
            apiURL: 'https://git.harbour.test/api/v3',
            app: null,
          },
        },
      },
      { token: 'export-token', appKey: null },
      createFakeClock(),
    ),
  ).toStrictEqual({
    repo: {
      repository: 'harbour/definitions',
      base: 'main',
      apiURL: 'https://git.harbour.test/api/v3',
      readToken: expect.any(Function),
    },
    text: { title: null, message: null, agentName: null, ownerName: 'your human' },
  });
});

test('it resolves the export text from the templates, the first agent name and the owner name', () => {
  expect(
    resolveDefinitionsExport(
      {
        definitions: {
          source: { kind: 'path', path: '/srv/definitions' },
          probeIntervalMs: 300_000,
          export: {
            repository: 'harbour/definitions',
            base: 'main',
            apiURL: 'https://api.github.com',
            app: null,
            title: 'skills: {operation} {skill}',
            message: '{agent} wrote it for {owner}.\n\n{notes}',
          },
        },
        agent: { names: ['Wren', 'Robin'] },
        owner: { name: 'Morgan' },
      },
      { token: 'export-token', appKey: null },
      createFakeClock(),
    )?.text,
  ).toStrictEqual({
    title: 'skills: {operation} {skill}',
    message: '{agent} wrote it for {owner}.\n\n{notes}',
    agentName: 'Wren',
    ownerName: 'Morgan',
  });
});

test('it refuses a definitions repo when the secrets file holds no token', () => {
  expect(() =>
    resolveDefinitionsExport(
      {
        definitions: {
          source: { kind: 'path', path: '/srv/definitions' },
          probeIntervalMs: 300_000,
          export: {
            repository: 'harbour/definitions',
            base: 'main',
            apiURL: 'https://api.github.com',
            app: null,
            title: null,
            message: null,
          },
        },
        agent: { names: [] },
        owner: { name: 'your human' },
      },
      { token: null, appKey: null },
      createFakeClock(),
    ),
  ).toThrowWithMessage(
    Error,
    'definitions.export names no app, so the secrets file needs definitions_export_token',
  );
});

test.each([
  [
    'the secrets file holds no app key',
    { token: null, appKey: null },
    'definitions.export names an app, so the secrets file needs definitions_export_app_key',
  ],
  [
    'the secrets file holds both the token and the app key',
    { token: 'export-token', appKey: 'pem' },
    'the secrets file holds definitions_export_token, and definitions.export names an app: sign the export in with the token or with the app, not both',
  ],
])('it refuses an app when %s', (_title, secrets, message) => {
  expect(() =>
    resolveDefinitionsExport(setupTest().appConfig, secrets, createFakeClock()),
  ).toThrowWithMessage(Error, message);
});

test('it refuses the token path when the secrets file holds an app key too', () => {
  const ctx = setupTest();

  expect(() =>
    resolveDefinitionsExport(
      {
        ...ctx.appConfig,
        definitions: {
          ...ctx.appConfig.definitions,
          export: { ...ctx.appConfig.definitions.export, app: null },
        },
      },
      { token: 'export-token', appKey: 'pem' },
      createFakeClock(),
    ),
  ).toThrowWithMessage(
    Error,
    'the secrets file holds definitions_export_app_key, but definitions.export names no app: sign the export in with the token or with the app, not both',
  );
});

test('it resolves an app with the key in the secrets file into a token reader', () => {
  const ctx = setupTest();

  const settings = resolveDefinitionsExport(
    ctx.appConfig,
    { token: null, appKey: 'pem' },
    createFakeClock(),
  );

  expect(settings?.repo.readToken).toBeFunction();
});

test('it times the installation token by the clock it is given, and mints again once the clock passes its renewal', async () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: Date.parse('2030-01-01T00:00:00Z') });
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privateKey = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const claims: unknown[] = [];

  network.use(
    http.post('https://api.github.com/app/installations/4242/access_tokens', (info) => {
      const jwt = info.request.headers.get('authorization')?.replace('Bearer ', '') ?? '';
      const encoded = jwt.split('.')[1] ?? '';
      const text = Buffer.from(encoded, 'base64url').toString();

      claims.push(JSON.parse(text));

      return HttpResponse.json({
        token: `installation-token-${claims.length}`,
        expires_at: new Date(clock.now() + 3_600_000).toISOString(),
      });
    }),
  );

  const settings = resolveDefinitionsExport(
    ctx.appConfig,
    { token: null, appKey: privateKey },
    clock,
  );

  const first = await settings?.repo.readToken();

  clock.advance(30 * 60_000);

  const second = await settings?.repo.readToken();

  clock.advance(30 * 60_000);

  const third = await settings?.repo.readToken();

  const tokens = [first, second, third];

  expect({ tokens, claims }).toStrictEqual({
    tokens: ['installation-token-1', 'installation-token-1', 'installation-token-2'],
    claims: [
      { iss: 'Iv1.harbour', iat: 1_893_455_940, exp: 1_893_456_540 },
      { iss: 'Iv1.harbour', iat: 1_893_459_540, exp: 1_893_460_140 },
    ],
  });
});
