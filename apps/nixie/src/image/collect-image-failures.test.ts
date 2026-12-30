import { expect, test } from 'bun:test';
import { collectImageFailures } from './collect-image-failures.ts';
import type { ImageObservations, ServedObservations } from './types.ts';

function setupTest() {
  const servedURL = 'http://localhost:41873';

  const passing: ImageObservations = {
    user: '10001',
    appFiles: [
      'encoder',
      'main.js',
      'model-guest.js',
      'node_modules',
      'page-guest.js',
      'script-check.js',
      'script-guest.js',
      'sqlite-worker.js',
      'web',
    ],
    install: { exitCode: 0, output: 'installed /data/nixie.db\n' },
    reinstall: {
      exitCode: 1,
      output: 'refused exists: a file is already at /data/nixie.db, left by an earlier install',
    },
    start: {
      exitCode: 0,
      output:
        '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"1","event":"nixie.stopped"}\n',
    },
    restart: {
      exitCode: 0,
      output:
        '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"1","event":"nixie.stopped"}\n',
    },
    wrongKey: {
      exitCode: 1,
      output: '{"time":"0","event":"nixie.start_refused","level":"error","reason":"key"}\n',
    },
    missingKey: {
      exitCode: 1,
      output:
        '{"time":"0","event":"nixie.start_refused","level":"error","reason":"missing-root"}\n',
    },
    sandboxManifest: {
      exitCode: 0,
      output: `{"model":"oven/bun:1.5.0-slim@sha256:${'a'.repeat(64)}","code":"garden/code@sha256:b2","computer":"garden/computer@sha256:d4","draw":"garden/draw@sha256:c3"}\n`,
    },
    sandboxImages: {
      code: 'garden/code@sha256:b2',
      computer: 'garden/computer@sha256:d4',
      draw: 'garden/draw@sha256:c3',
    },
    encoderCheck: {
      exitCode: 0,
      output:
        'the encoder in /app/encoder encoded a query as 768 numbers and matched it by meaning\n',
    },
    served: {
      run: {
        exitCode: 0,
        output: `{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"0","event":"nixie.serving","url":"${servedURL}"}\n{"time":"1","event":"nixie.stopped"}\n`,
      },
      url: servedURL,
      pageFailures: [],
      operations: [
        'devices.list',
        'devices.revoke',
        'kernel.activity',
        'rules.list',
        'conversation.list',
        'conversation.create-thread',
        'conversation.read-thread',
        'conversation.send',
        'conversation.read',
      ],
      refusedStatus: 401,
    },
  };

  return { passing };
}

test('it finds nothing wrong with an image that met every expectation', () => {
  const ctx = setupTest();

  expect(collectImageFailures(ctx.passing)).toStrictEqual([]);
});

test.each<[string, Partial<ImageObservations>, string]>([
  ['runs as root', { user: '0' }, 'the image runs as user 0, not the nixie user 10001'],
  [
    'carries more than the bundle',
    {
      appFiles: [
        'encoder',
        'main.js',
        'model-guest.js',
        'node_modules',
        'page-guest.js',
        'script-check.js',
        'script-guest.js',
        'sqlite-worker.js',
        'tests',
        'web',
      ],
    },
    "/app holds encoder, main.js, model-guest.js, node_modules, page-guest.js, script-check.js, script-guest.js, sqlite-worker.js, tests, web, not the encoder, the bundle main.js, the model guest, its node_modules, the page guest, the script check, the script guest, the store's SQLite worker and the web client",
  ],
  [
    'carries no SQLite worker for the store',
    {
      appFiles: [
        'encoder',
        'main.js',
        'model-guest.js',
        'node_modules',
        'page-guest.js',
        'script-check.js',
        'script-guest.js',
        'web',
      ],
    },
    "/app holds encoder, main.js, model-guest.js, node_modules, page-guest.js, script-check.js, script-guest.js, web, not the encoder, the bundle main.js, the model guest, its node_modules, the page guest, the script check, the script guest, the store's SQLite worker and the web client",
  ],
  [
    'fails its install',
    { install: { exitCode: 1, output: 'refused missing-root: put the key at /k' } },
    'install exited 1: refused missing-root: put the key at /k',
  ],
  [
    'installs twice',
    { reinstall: { exitCode: 0, output: 'installed /data/nixie.db' } },
    'a second install was not refused: installed /data/nixie.db',
  ],
  [
    'stops a start with an error',
    {
      start: {
        exitCode: 1,
        output:
          '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"1","event":"kernel.stop_failed","step":"x"}\n{"time":"1","event":"nixie.stopped"}\n',
      },
    },
    'start exited 1, not 0 after running and stopping: {"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"1","event":"kernel.stop_failed","step":"x"}\n{"time":"1","event":"nixie.stopped"}\n',
  ],
  [
    'prints a line that is no log line',
    {
      start: {
        exitCode: 0,
        output:
          '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\nthe kettle is on\n{"time":"1","event":"nixie.stopped"}\n',
      },
    },
    'start exited 0, not 0 after running and stopping: {"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\nthe kettle is on\n{"time":"1","event":"nixie.stopped"}\n',
  ],
  [
    'restarts on another store',
    {
      restart: {
        exitCode: 0,
        output:
          '{"time":"0","event":"nixie.running","dataPath":"/tmp/nixie.db"}\n{"time":"1","event":"nixie.stopped"}\n',
      },
    },
    'restart exited 0, not 0 after running and stopping: {"time":"0","event":"nixie.running","dataPath":"/tmp/nixie.db"}\n{"time":"1","event":"nixie.stopped"}\n',
  ],
  [
    'names no sandbox image that it was built with',
    { sandboxManifest: { exitCode: 0, output: '{"model":"oven/bun:1.5.0-slim"}' } },
    'sandbox-manifest exited 0, not 0 naming the Bun image and {"code":"garden/code@sha256:b2","computer":"garden/computer@sha256:d4","draw":"garden/draw@sha256:c3"}: {"model":"oven/bun:1.5.0-slim"}',
  ],
  [
    'fails its encoder check',
    { encoderCheck: { exitCode: 1, output: 'no encoder at /app/encoder' } },
    'check-encoder exited 1: no encoder at /app/encoder',
  ],
  [
    'starts with another root key',
    {
      wrongKey: {
        exitCode: 0,
        output: '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}',
      },
    },
    'a start with another root key was not refused: {"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}',
  ],
  [
    'starts with no root key',
    {
      missingKey: {
        exitCode: 0,
        output: '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}',
      },
    },
    'a start with no root key was not refused: {"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}',
  ],
])('it names an image that %s', (_name, change, failure) => {
  const ctx = setupTest();

  expect(collectImageFailures({ ...ctx.passing, ...change })).toStrictEqual([failure]);
});

test.each<[string, Partial<ServedObservations>, string]>([
  ['serves no web client', { pageFailures: ['missing client module'] }, 'missing client module'],
  [
    'lists no rules to a signed-in device',
    {
      operations: [
        'devices.list',
        'kernel.activity',
        'conversation.list',
        'conversation.create-thread',
        'conversation.read-thread',
        'conversation.send',
        'conversation.read',
      ],
    },
    'a signed-in device did not list rules.list',
  ],
  [
    'omits conversation access',
    { operations: ['devices.list', 'kernel.activity', 'rules.list'] },
    'a signed-in device did not list conversation.list, conversation.create-thread, conversation.read-thread, conversation.send, conversation.read',
  ],
  ['lets a wrong token in', { refusedStatus: 200 }, 'a wrong session token got 200, not 401'],
  [
    'never says it serves',
    {
      run: {
        exitCode: 0,
        output:
          '{"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"1","event":"nixie.stopped"}\n',
      },
    },
    'the served start exited 0, not 0 serving http://localhost:41873: {"time":"0","event":"nixie.running","dataPath":"/data/nixie.db"}\n{"time":"1","event":"nixie.stopped"}\n',
  ],
])('it names a served run that %s', (_name, change, failure) => {
  const ctx = setupTest();
  const served = { ...ctx.passing.served, ...change };

  expect(collectImageFailures({ ...ctx.passing, served })).toStrictEqual([failure]);
});
