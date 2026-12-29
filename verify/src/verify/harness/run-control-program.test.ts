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

  // A stand-in for the test build. It enrols the harness and makes one request to each configured
  // service when a test opens its route.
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

      if (path === '/model') {
        const model = JSON.parse(process.env.NIXIE_TEST_MODEL);
        const address = new URL(model.baseURL);

        if (address.protocol !== 'http:' || address.hostname !== '127.0.0.1') {
          throw new Error('the test model must be on loopback');
        }

        const answer = await fetch(model.baseURL + '/v1/messages', {
          method: 'POST',
          body: JSON.stringify({ model: model.model, max_tokens: 32, stream: true }),
          redirect: 'error',
        });

        return Response.json({
          model,
          localOrigins: process.env.NIXIE_LOCAL_ORIGINS.split(','),
          status: answer.status,
          reply: await answer.text(),
        });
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

  const start = async (realModel: ControlProgramOptions['realModel']) => {
    const stopped = new AbortController();

    const serving = Promise.withResolvers<Parameters<ControlProgramOptions['onServing']>[0]>();

    const running = runControlProgram({
      cliPath,
      env: {
        PATH: process.env['PATH'],
        NIXIE_DATA_PATH: join(folder, 'data', 'nixie.db'),
        NIXIE_ROOT_KEY_PATH: join(folder, 'data', 'root.key'),
        NIXIE_LOCAL_ORIGINS: 'http://127.0.0.1:9',
        NIXIE_IMPD_TOKEN_PATH: join(folder, 'data', 'impd.token'),
      },
      nixiePort: 0,
      controlPort: 0,
      toolServerPort: 0,
      realModel,
      realModelPersona: null,
      commit: null,
      resetRefusal: null,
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
      readModelReply: async (): Promise<unknown> => {
        const answer = await fetch(new URL('/model', served.web));

        return answer.json();
      },
      readSpeechStatus: async (): Promise<unknown> => {
        const answer = await fetch(new URL('/speech', served.web));

        return answer.json();
      },
    };
  };

  return { start };
}

test('it brings the speech service back when it resets the data', async () => {
  const ctx = await setupTest();
  const program = await ctx.start(null);

  await program.post(controlRoutes.updateSpeechService.path, { state: 'off' });

  const statusBeforeReset = await program.readSpeechStatus();

  invariant(
    statusBeforeReset === 503,
    `the speech service answered ${String(statusBeforeReset)} while off`,
  );

  const reset = await program.post(controlRoutes.resetData.path, {});
  const statusAfterReset = await program.readSpeechStatus();

  // the service asks a plain request to open a socket, and answers 503 while it is off
  expect({ reset, statusAfterReset }).toStrictEqual({
    reset: { model: 'scripted' },
    statusAfterReset: 426,
  });
});

test('it passes the preview model to nixie on loopback and sends its calls through the gateway', async () => {
  const ctx = await setupTest();

  const requests: unknown[] = [];

  const gateway = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/preview/v1/messages': async (request) => {
        const body: unknown = await request.json();

        requests.push(body);

        return new Response('from the gateway');
      },
    },
  });

  registerTestCleanup(() => gateway.stop(true));

  const program = await ctx.start({ url: new URL('/preview', gateway.url).href, model: 'fern' });
  const answer = await program.readModelReply();

  expect({ answer, requests }).toStrictEqual({
    answer: {
      model: {
        baseURL: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/preview$/u),
        model: 'fern',
        effort: 'low',
        contextWindow: 1_000_000,
        plan: true,
      },
      localOrigins: ['http://127.0.0.1:9', expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/u)],
      status: 200,
      reply: 'from the gateway',
    },
    requests: [{ model: 'fern', max_tokens: 32, stream: true }],
  });
});

test('it passes the scripted model to nixie on loopback', async () => {
  const ctx = await setupTest();
  const program = await ctx.start(null);

  await program.post(controlRoutes.addReply.path, { text: 'Scripted plums.' });

  const answer = await program.readModelReply();

  expect(answer).toStrictEqual({
    model: {
      baseURL: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/u),
      model: 'claude-haiku-5-5',
      effort: 'medium',
      contextWindow: 200_000,
    },
    localOrigins: ['http://127.0.0.1:9', expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/u)],
    status: 200,
    reply: expect.stringContaining('Scripted plums.'),
  });
});
