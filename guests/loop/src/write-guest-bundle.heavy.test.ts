import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeFrame, hostFrameLimitBytes, makeFrameDecoder } from '@heynixie/wire/guest';
import type { LoopTurnProfile } from '@heynixie/wire/loop';
import { $ } from 'bun';
import { buildMessagesStream } from './test-utils/build-messages-stream';
import { buildMockRequestFrame } from './test-utils/build-mock-request-frame';
import { buildResponsesStream } from './test-utils/build-responses-stream';
import { buildScriptedModelAPI } from './test-utils/build-scripted-model-api';
import { parseBundleArgs, writeGuestBundle } from './write-guest-bundle';

test('it reads the out folder from the flag', () => {
  expect(parseBundleArgs(['--out', '/out/loop'])).toStrictEqual({
    isValid: true,
    args: { outDir: '/out/loop' },
  });
});

test('it refuses no flag with the usage', () => {
  expect(parseBundleArgs([])).toStrictEqual({
    isValid: false,
    usage: 'usage: bun write-guest-bundle.ts --out <out_dir>',
  });
});

test('it exits non-zero with the usage when the flag is missing', async () => {
  const result = await $`${process.execPath} ${join(import.meta.dir, 'write-guest-bundle.ts')}`
    .nothrow()
    .quiet();

  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toStrictEqual({
    exitCode: 2,
    stderr: 'usage: bun write-guest-bundle.ts --out <out_dir>\n',
  });
});

test('it writes one bundle that holds the provider package and only the guest and wire sources', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'nixie-loop-bundle-'));

  onTestFinished(() => rm(outDir, { recursive: true, force: true }));

  await writeGuestBundle({ outDir });

  const main = await readFile(join(outDir, 'main.js'), 'utf8');

  const sources = [...main.matchAll(/^\/\/ (?<source>\S+\.(?:ts|js|mjs|cjs|json))$/gmu)].map(
    (found) => found.groups?.['source'] ?? '',
  );

  const workspaceSources = sources.filter((source) => !source.includes('node_modules/'));

  expect({
    files: await readdir(outDir),
    holdsPackage: sources.some((source) => source.includes('@earendil-works/pi-ai/')),
    holdsEntry: workspaceSources.includes('guests/loop/src/main.ts'),
    workspaceSources,
    importsWorkspace: main.includes('@heynixie/'),
  }).toStrictEqual({
    files: ['main.js'],
    holdsPackage: true,
    holdsEntry: true,
    workspaceSources: expect.toSatisfyAll(
      (source: string) => source.startsWith('guests/loop/') || source.startsWith('libs/wire/'),
    ),
    importsWorkspace: false,
  });
});

// The bundle is the file the image runs, so each adapter must find all it loads inside it.
test.each([
  {
    name: 'an Anthropic API key',
    profile: { credential: { kind: 'api_key' } },
    stream: buildMessagesStream({
      blocks: [{ type: 'text', text: 'Kale.' }],
      stopReason: 'end_turn',
    }),
    text: 'Kale.',
  },
  {
    name: 'a Claude plan',
    profile: { credential: { kind: 'claude_plan' } },
    stream: buildMessagesStream({
      blocks: [{ type: 'text', text: 'Leek.' }],
      stopReason: 'end_turn',
    }),
    text: 'Leek.',
  },
  {
    name: 'an OpenAI API key',
    profile: { api: 'openai-responses', model: 'gpt-6.2-sol', credential: { kind: 'api_key' } },
    stream: buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Chard.' }],
      status: 'completed',
    }),
    text: 'Chard.',
  },
  {
    name: 'a ChatGPT plan',
    profile: {
      api: 'openai-responses',
      model: 'gpt-6.2-sol',
      credential: { kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' },
    },
    stream: buildResponsesStream({
      items: [{ type: 'message', id: 'msg_1', text: 'Beet.' }],
      status: 'completed',
    }),
    text: 'Beet.',
  },
] satisfies { name: string; profile: Partial<LoopTurnProfile>; stream: unknown; text: string }[])(
  'it answers a request through the bundle on $name',
  async (row) => {
    const outDir = await mkdtemp(join(tmpdir(), 'nixie-loop-bundle-'));

    onTestFinished(() => rm(outDir, { recursive: true, force: true }));

    await writeGuestBundle({ outDir });

    const api = buildScriptedModelAPI([row.stream]);
    const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: api.answerRequest });

    onTestFinished(() => server.stop(true));

    const guest = Bun.spawn([process.execPath, join(outDir, 'main.js')], {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore',
    });

    onTestFinished(() => {
      guest.kill();
    });

    const frame = buildMockRequestFrame({
      request: 3,
      profile: { ...row.profile, baseURL: `http://127.0.0.1:${server.port}` },
    });

    const frameBytes = new TextEncoder().encode(JSON.stringify(frame));

    await guest.stdin.write(encodeFrame(frameBytes));
    await guest.stdin.end();

    const decode = makeFrameDecoder(hostFrameLimitBytes);
    const frames: unknown[] = [];

    for await (const chunk of guest.stdout) {
      for (const message of decode(chunk)) {
        frames.push(JSON.parse(new TextDecoder().decode(message)));
      }
    }

    const textBlock = expect.objectContaining({ type: 'text', text: row.text });
    const message = expect.objectContaining({ content: [textBlock] });

    expect(frames).toStrictEqual([
      expect.objectContaining({ request: 3, type: 'answer', message }),
    ]);
  },
);
