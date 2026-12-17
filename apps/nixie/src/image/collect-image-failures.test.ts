import { expect, test } from 'bun:test';
import { NO_RULES_WARNING } from '../rules/constants.ts';
import { collectImageFailures } from './collect-image-failures.ts';
import type { ImageObservations, ServedObservations } from './types.ts';

function setupTest() {
  const installationID = '2f1d6c0e-8a7b-4c3d-9e2f-1a0b9c8d7e6f';
  const reminderText = 'water the tomato seedlings';
  const servedURL = 'http://127.0.0.1:41873';

  const passing: ImageObservations = {
    user: '10001',
    appFiles: ['encoder', 'main.js', 'model-guest.js', 'node_modules', 'web'],
    install: { exitCode: 0, output: `installed ${installationID}\n` },
    reinstall: { exitCode: 1, output: 'refused check: a file is already at /data/nixie.db' },
    start: {
      exitCode: 0,
      output: `${NO_RULES_WARNING}\nrunning ${installationID}\nstopped; closed encoder, keyword-index, store\n`,
    },
    restart: {
      exitCode: 0,
      output: `${NO_RULES_WARNING}\nrunning ${installationID}\nstopped; closed encoder, keyword-index, store\n`,
    },
    wrongKey: {
      exitCode: 1,
      output: 'start failed at check: key-mismatched: the key ring does not open this log',
    },
    missingKey: {
      exitCode: 1,
      output: 'start failed at build: missing-root: put the 32-byte root key at /k',
    },
    encoderCheck: {
      exitCode: 0,
      output:
        'the encoder in /app/encoder encoded a query as 768 numbers and matched it by meaning\n',
    },
    served: {
      run: {
        exitCode: 0,
        output: `${NO_RULES_WARNING}\nrunning ${installationID}\nserving ${servedURL}\nstopped; closed encoder, keyword-index, store\n`,
      },
      url: servedURL,
      page: '<!doctype html><html><body><div id="root"></div></body></html>',
      texts: ['image check: posted through the API', 'image check: posted in the browser'],
      refusedStatus: 401,
      isShownInBrowser: true,
    },
    deliveryRuns: [
      {
        exitCode: 0,
        output: `${NO_RULES_WARNING}\nrunning 9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d\nstopped; closed encoder, keyword-index, store\n`,
      },
      {
        exitCode: 0,
        output: `${NO_RULES_WARNING}\nrunning 9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d\nstopped; closed encoder, keyword-index, store\n`,
      },
    ],
    delivered: [reminderText],
    deliveredAfterRestart: [reminderText],
  };

  return { passing, reminderText };
}

test('it finds nothing wrong with an image that met every expectation', () => {
  const ctx = setupTest();

  expect(collectImageFailures(ctx.passing, ctx.reminderText)).toStrictEqual([]);
});

test('it names a failed install, and each start it then cannot match to an installation', () => {
  const ctx = setupTest();
  const failed = { ...ctx.passing, install: { exitCode: 1, output: 'refused migrate: x' } };

  expect(collectImageFailures(failed, ctx.reminderText)).toStrictEqual([
    'install exited 1: refused migrate: x',
    `start exited 0, not 0 with the installed ID: ${ctx.passing.start.output}`,
    `restart exited 0, not 0 with the installed ID: ${ctx.passing.restart.output}`,
    `the served start exited 0, not 0 serving ${ctx.passing.served.url}: ${ctx.passing.served.run.output}`,
  ]);
});

test.each<[string, Partial<ImageObservations>, string]>([
  ['runs as root', { user: '0' }, 'the image runs as user 0, not the nixie user 10001'],
  [
    'carries more than the bundle',
    { appFiles: ['encoder', 'main.js', 'model-guest.js', 'node_modules', 'tests', 'web'] },
    '/app holds encoder, main.js, model-guest.js, node_modules, tests, web, not the encoder, the bundle main.js, the model guest, its node_modules and the web client',
  ],
  [
    'installs twice',
    { reinstall: { exitCode: 0, output: 'installed x' } },
    'a second install was not refused: installed x',
  ],
  [
    'restarts as another installation',
    {
      restart: {
        exitCode: 0,
        output: `${NO_RULES_WARNING}\nrunning 00000000-0000-0000-0000-000000000000\nstopped; closed encoder, keyword-index, store`,
      },
    },
    `restart exited 0, not 0 with the installed ID: ${NO_RULES_WARNING}\nrunning 00000000-0000-0000-0000-000000000000\nstopped; closed encoder, keyword-index, store`,
  ],
  [
    'starts with another root key',
    { wrongKey: { exitCode: 0, output: 'running x' } },
    'a start with another root key was not refused: running x',
  ],
  [
    'starts with no root key',
    { missingKey: { exitCode: 0, output: 'running x' } },
    'a start with no root key was not refused: running x',
  ],
  [
    'fails to start on the seeded store',
    {
      deliveryRuns: [
        {
          exitCode: 1,
          output: 'start failed at check: key-mismatched: the key ring does not open this log',
        },
        {
          exitCode: 0,
          output: `${NO_RULES_WARNING}\nrunning 9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d\nstopped; closed encoder, keyword-index, store\n`,
        },
      ],
    },
    'delivery run 1 exited 1: start failed at check: key-mismatched: the key ring does not open this log',
  ],
  [
    'never delivers the reminder',
    { delivered: [] },
    'the image delivered [], not the due reminder once',
  ],
  [
    'delivers the reminder again after a restart',
    { deliveredAfterRestart: ['water the tomato seedlings', 'water the tomato seedlings'] },
    'after a restart the conversation holds [water the tomato seedlings | water the tomato seedlings], not the reminder once',
  ],
  [
    'matches a question to the wrong note',
    { encoderCheck: { exitCode: 1, output: 'refused encoder: the question landed nearer x' } },
    'check-encoder exited 1: refused encoder: the question landed nearer x',
  ],
])('it names an image that %s', (_, change, failure) => {
  const ctx = setupTest();

  expect(collectImageFailures({ ...ctx.passing, ...change }, ctx.reminderText)).toStrictEqual([
    failure,
  ]);
});

test.each<[string, Partial<ServedObservations>, string]>([
  [
    'serves no web client page',
    { page: 'this nixie serves no web client' },
    "http://127.0.0.1:41873 did not serve the web client's page: this nixie serves no web client",
  ],
  [
    'lets a wrong session token in',
    { refusedStatus: 200 },
    'a wrong session token got 200, not 401',
  ],
  [
    'shows the browser nothing after sign-in',
    { isShownInBrowser: false },
    'the browser did not sign in and show the message it posted',
  ],
  [
    'loses a post the owner made',
    { texts: ['image check: posted through the API'] },
    "the owner read [image check: posted through the API] back, not the API's post then the browser's",
  ],
])('it names an image whose served run %s', (_, change, failure) => {
  const ctx = setupTest();
  const seen = { ...ctx.passing, served: { ...ctx.passing.served, ...change } };

  expect(collectImageFailures(seen, ctx.reminderText)).toStrictEqual([failure]);
});
