import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { askCheckGuest } from './ask-check-guest';

function setupTest() {
  const folder = createTempDir('ask-check-guest');

  return { folder: folder.path };
}

test('it returns the reply that the guest sends, cost included', async () => {
  const ctx = setupTest();
  const entryPath = join(ctx.folder, 'guest.js');

  await Bun.write(
    entryPath,
    `
for await (const _chunk of Bun.stdin.stream()) {
  break;
}
const body = new TextEncoder().encode(JSON.stringify({ kind: 'answer', output: { verdict: 'asserted' }, costUSD: 0.5, durationMs: 9, apiMs: 7 }));
const frame = new Uint8Array(4 + body.length);
new DataView(frame.buffer).setUint32(0, body.length);
frame.set(body, 4);
process.stdout.write(frame);
`,
  );

  const reply = await askCheckGuest({
    entryPath,
    env: { PATH: process.env['PATH'] },
    signal: new AbortController().signal,
    request: {
      profile: {
        harness: 'agent-sdk',
        model: 'claude-sonnet-5-5',
        baseURL: 'https://api.anthropic.com',
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      systemPrompt: 'You check one candidate memory.',
      input: 'I take my coffee black',
    },
  });

  expect(reply).toStrictEqual({
    kind: 'answer',
    output: { verdict: 'asserted' },
    costUSD: 0.5,
    durationMs: 9,
    apiMs: 7,
  });
});

test('it keeps the cost of a successful reply that has no structured output', async () => {
  const ctx = setupTest();
  const entryPath = join(ctx.folder, 'guest.js');

  await Bun.write(
    entryPath,
    `
for await (const _chunk of Bun.stdin.stream()) {
  break;
}
const body = new TextEncoder().encode(JSON.stringify({ kind: 'answer', output: undefined, costUSD: 0.5, durationMs: 9, apiMs: 7 }));
const frame = new Uint8Array(4 + body.length);
new DataView(frame.buffer).setUint32(0, body.length);
frame.set(body, 4);
process.stdout.write(frame);
`,
  );

  const reply = await askCheckGuest({
    entryPath,
    env: { PATH: process.env['PATH'] },
    signal: new AbortController().signal,
    request: {
      profile: {
        harness: 'agent-sdk',
        model: 'claude-sonnet-5-5',
        baseURL: 'https://api.anthropic.com',
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      systemPrompt: 'You check one candidate memory.',
      input: 'I take my coffee black',
    },
  });

  expect(reply).toMatchObject({ kind: 'answer', costUSD: 0.5 });
});

test('it ends the guest group when the guest exits with no reply', async () => {
  const ctx = setupTest();
  const entryPath = join(ctx.folder, 'guest.js');
  const pidPath = join(ctx.folder, 'sleeper.pid');

  await Bun.write(
    entryPath,
    `
const sleeper = Bun.spawn(['sleep', '30'], { stdio: ['ignore', 'ignore', 'ignore'] });
sleeper.unref();
await Bun.write(process.env.SLEEPER_PID_PATH, String(sleeper.pid));
`,
  );

  const asked = askCheckGuest({
    entryPath,
    env: { PATH: process.env['PATH'], SLEEPER_PID_PATH: pidPath },
    signal: new AbortController().signal,
    request: {
      profile: {
        harness: 'agent-sdk',
        model: 'claude-sonnet-5-5',
        baseURL: 'https://api.anthropic.com',
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      systemPrompt: 'You check one candidate memory.',
      input: 'I take my coffee black',
    },
  });

  expect(asked).rejects.toThrow('the check guest sent no reply');

  const sleeperID = await waitFor(async () => {
    const text = await Bun.file(pidPath).text();

    expect(text).toMatch(/^\d+$/u);

    return Number(text);
  });

  await waitFor(() => {
    expect(() => process.kill(sleeperID, 0)).toThrow();
  });
});

test('it ends the guest group when the signal aborts', async () => {
  const ctx = setupTest();
  const entryPath = join(ctx.folder, 'guest.js');
  const pidPath = join(ctx.folder, 'sleeper.pid');

  const controller = new AbortController();

  await Bun.write(
    entryPath,
    `
const sleeper = Bun.spawn(['sleep', '30'], { stdio: ['ignore', 'ignore', 'ignore'] });
sleeper.unref();
await Bun.write(process.env.SLEEPER_PID_PATH, String(sleeper.pid));
await Bun.sleep(30_000);
`,
  );

  const asked = askCheckGuest({
    entryPath,
    env: { PATH: process.env['PATH'], SLEEPER_PID_PATH: pidPath },
    signal: controller.signal,
    request: {
      profile: {
        harness: 'agent-sdk',
        model: 'claude-sonnet-5-5',
        baseURL: 'https://api.anthropic.com',
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      systemPrompt: 'You check one candidate memory.',
      input: 'I take my coffee black',
    },
  });

  const sleeperID = await waitFor(async () => {
    const text = await Bun.file(pidPath).text();

    expect(text).toMatch(/^\d+$/u);

    return Number(text);
  });

  controller.abort();

  expect(asked).rejects.toThrow('the check guest sent no reply');

  await waitFor(() => {
    expect(() => process.kill(sleeperID, 0)).toThrow();
  });
});

test('it rejects with the missing reply when a signal kills the guest', async () => {
  const ctx = setupTest();
  const entryPath = join(ctx.folder, 'guest.js');

  await Bun.write(entryPath, "process.kill(process.pid, 'SIGKILL');\n");

  const asked = askCheckGuest({
    entryPath,
    env: { PATH: process.env['PATH'] },
    signal: new AbortController().signal,
    request: {
      profile: {
        harness: 'agent-sdk',
        model: 'claude-sonnet-5-5',
        baseURL: 'https://api.anthropic.com',
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      systemPrompt: 'You check one candidate memory.',
      input: 'I take my coffee black',
    },
  });

  expect(asked).rejects.toThrow('the check guest sent no reply');
});
