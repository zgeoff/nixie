import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { registerTestCleanup } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { controlHeaderName } from './constants.ts';
import { controlRoutes } from './control-routes.ts';
import { runControlProgram } from './run-control-program.ts';
import type { ControlProgramOptions } from './run-control-program.ts';

async function setupTest() {
  const folder = createTempDir('control-program').path;
  const cliPath = join(folder, 'program.js');

  // A stand-in for nixie's program: it enrols the harness, and `/speech` answers with the status that
  // the speech service gives it.
  const program = `
const command = process.argv[2];

if (command === 'enrol-code') {
  console.log('enrolment code FERN-42, works once');
}

if (command === 'start') {
  process.on('message', () => {});

  const standIns = JSON.parse(process.env.NIXIE_TEST_STAND_INS);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: Number(process.env.NIXIE_PORT),
    fetch: async (request) => {
      const path = new URL(request.url).pathname;

      if (path.endsWith('/enrol')) {
        return Response.json({ json: { token: 'a-session' } });
      }

      if (path === '/speech') {
        const answer = await fetch(new URL('/v1/realtime', standIns['https://api.grok.com']), {
          headers: { authorization: 'Bearer a-stand-in-speech-key' },
        });

        return Response.json(answer.status);
      }

      return new Response(null, { status: 503 });
    },
  });

  console.log(JSON.stringify({ event: 'nixie.serving', url: server.url.origin }));
} else {
  process.exit(0);
}
`;

  await writeFile(cliPath, program);

  const stopped = new AbortController();

  const serving = Promise.withResolvers<Parameters<ControlProgramOptions['onServing']>[0]>();

  const running = runControlProgram({
    cliPath,
    env: {
      PATH: process.env['PATH'],
      NIXIE_DATA_PATH: join(folder, 'data', 'nixie.db'),
      NIXIE_ROOT_KEY_PATH: join(folder, 'data', 'root.key'),
      NIXIE_MODEL_KEY_PATH: join(folder, 'data', 'model.key'),
      NIXIE_IMPD_TOKEN_PATH: join(folder, 'data', 'impd.token'),
    },
    nixiePort: 0,
    controlPort: 0,
    toolServerPort: 0,
    realModelURL: null,
    realModelPersona: null,
    commit: null,
    resetRefusal: null,
    backupJob: null,
    pickRoutes: () => ({}),
    onServing: serving.resolve,
    stopped,
  });

  registerTestCleanup(async () => {
    stopped.abort();

    await running;
  });

  const waitForEnd = async (): Promise<never> => {
    await running;

    throw new Error('the program ended before it served');
  };

  const served = await Promise.race([serving.promise, waitForEnd()]);

  const post = async (path: string, input: object): Promise<unknown> => {
    const answer = await fetch(new URL(path, served.control), {
      method: 'POST',
      headers: { [controlHeaderName]: '1' },
      body: JSON.stringify(input),
    });

    const text = await answer.text();

    invariant(answer.ok, `${path} answered ${String(answer.status)}: ${text}`);

    return JSON.parse(text);
  };

  return {
    post,
    readSpeechStatus: async (): Promise<unknown> => {
      const answer = await fetch(new URL('/speech', served.web));

      return answer.json();
    },
  };
}

test('it brings the speech service back when it resets the data', async () => {
  const ctx = await setupTest();

  await ctx.post(controlRoutes.updateSpeechService.path, { state: 'off' });

  const statusBeforeReset = await ctx.readSpeechStatus();

  invariant(
    statusBeforeReset === 503,
    `the speech service answered ${String(statusBeforeReset)} while off`,
  );

  const reset = await ctx.post(controlRoutes.resetData.path, {});
  const statusAfterReset = await ctx.readSpeechStatus();

  // the service asks a plain request to open a socket, and answers 503 while it is off
  expect({ reset, statusAfterReset }).toStrictEqual({
    reset: { model: 'scripted' },
    statusAfterReset: 426,
  });
});
