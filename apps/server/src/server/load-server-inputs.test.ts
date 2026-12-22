import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webFetchDefaults } from '@heynixie/connectors/web';
import type { Logger } from '@heynixie/logger';
import { makeSecretFinder } from '@heynixie/secret-scan';
import { buildWorkTracker } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { makeOwnValueSearch } from '../turn/make-own-value-search';
import type { CrashHarness } from './join-crash-harness';
import { loadServerInputs } from './load-server-inputs';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-server-inputs-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { directory };
}

test('it resolves the export text from the templates, the first agent name and the resolved owner name', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: ['agent:', '  names: [Wren, Robin]', 'owner:', '  name: deployment:owner_name'],
    secrets: ['definitions_export_token: token-a', 'settings:', '  owner_name: Morgan'],
    definitions: [
      'export:',
      '  repository: harbour/definitions',
      "  title: 'skills: {operation} {skill}'",
      "  message: '{agent} wrote it for {owner}.'",
    ],
  });

  const inputs = await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log: mock<Logger>(),
    clock: createFakeClock(),
    fetch,
  });

  expect(inputs.definitionsExport?.text).toStrictEqual({
    title: 'skills: {operation} {skill}',
    message: '{agent} wrote it for {owner}.',
    agentName: 'Wren',
    ownerName: 'Morgan',
  });
});

test('it makes the default web fetch and turn-input scans refuse the push key from the first scan', async () => {
  const ctx = await setupTest();

  const pushKey = Buffer.alloc(32, 9).toString('base64url');
  const publicKey = Buffer.alloc(65, 3).toString('base64url');

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: [
      'channels:',
      '  push:',
      '    client_url: https://nixie.example.org',
      `    vapid_public_key: ${publicKey}`,
      '    vapid_private_key: deployment:vapid_private_key',
    ],
    secrets: ['settings:', `  vapid_private_key: ${pushKey}`],
  });

  const inputs = await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log: mock<Logger>(),
    clock: createFakeClock(),
    fetch,
  });

  const readOwnValues = () =>
    inputs.secrets.ownValues.read({
      entries: webFetchDefaults.secretOwnValues,
      minChars: webFetchDefaults.secretOwnValueMinChars,
    });

  expect({
    fetch: makeSecretFinder(
      readOwnValues,
      webFetchDefaults.secretOwnValueMinChars,
    )(`https://site.example/?k=${pushKey}`),
    turnInput: makeOwnValueSearch(readOwnValues)(new TextEncoder().encode(`note ${pushKey}`)),
  }).toStrictEqual({ fetch: { rule: 'nixie-secret' }, turnInput: true });
});

test('it refuses a manifest that lacks the image a part needs, before any image is used', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: [],
    secrets: [],
  });

  await writeFile(
    files.manifestPath,
    JSON.stringify({
      loop: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
    }),
  );

  await expect(
    loadServerInputs({
      configPath: files.configPath,
      manifestPath: files.manifestPath,
      sopsArgv: [files.sopsPath],
      log: mock<Logger>(),
      clock: createFakeClock(),
      fetch,
    }),
  ).rejects.toThrow(
    'nixie refuses to start: the web_fetch part needs the fetch image; the computer part needs the computer image; the code_run part needs the code image, and the sandbox manifest holds loop',
  );
});

test('it starts with a manifest that holds no render image, and holds none for it', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: [],
    secrets: [],
  });

  await writeFile(
    files.manifestPath,
    JSON.stringify({
      fetch: `ghcr.io/example/nixie-fetch@sha256:${'f'.repeat(64)}`,
      computer: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}`,
      code: `ghcr.io/example/nixie-code@sha256:${'d'.repeat(64)}`,
      loop: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
    }),
  );

  const inputs = await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log: mock<Logger>(),
    clock: createFakeClock(),
    fetch,
  });

  expect(Object.keys(inputs.images)).toStrictEqual(['loop', 'fetch', 'computer', 'code']);
});

test('it gives the images that the profiles and the parts need', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: [],
    secrets: [],
  });

  const inputs = await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log: mock<Logger>(),
    clock: createFakeClock(),
    fetch,
  });

  expect(Object.keys(inputs.images)).toStrictEqual(['loop', 'fetch', 'computer', 'render', 'code']);
});

test('it logs a warning that names each config key it does not know', async () => {
  const ctx = await setupTest();

  const log = mock<Logger>();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: ['modles: {}', 'tasks:', '  runner: 5'],
    secrets: [],
  });

  await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log,
    clock: createFakeClock(),
    fetch,
  });

  const warnings = log.mock.calls.filter(([event]) => event === 'config.unknown_key');

  expect(warnings).toStrictEqual([
    ['config.unknown_key', { key: 'modles' }, 'warn'],
    ['config.unknown_key', { key: 'tasks.runner' }, 'warn'],
  ]);
});

test('it loads a config that still holds the retired memory retrieval keys, and warns once for each', async () => {
  const ctx = await setupTest();

  const log = mock<Logger>();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: [
      'memory:',
      '  retrieval_items: 5',
      '  retrieval_self_notes: 2',
      '  retrieval_messages: 3',
      '  retrieval_min_score: 0.25',
      '  retrieval_min_similarity: 0.38',
    ],
    secrets: [],
  });

  await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log,
    clock: createFakeClock(),
    fetch,
  });

  const warnings = log.mock.calls.filter(([event]) => event === 'config.unknown_key');

  expect(warnings).toIncludeSameMembers([
    ['config.unknown_key', { key: 'memory.retrieval_items' }, 'warn'],
    ['config.unknown_key', { key: 'memory.retrieval_self_notes' }, 'warn'],
    ['config.unknown_key', { key: 'memory.retrieval_messages' }, 'warn'],
    ['config.unknown_key', { key: 'memory.retrieval_min_score' }, 'warn'],
    ['config.unknown_key', { key: 'memory.retrieval_min_similarity' }, 'warn'],
  ]);
});

test('it stamps a text of the faked phone provider with the time of the crash harness clock', async () => {
  const ctx = await setupTest();

  const files = await writeBootFiles(ctx.directory, 'http://127.0.0.1:4010', {
    config: [
      'phone:',
      '  number: deployment:phone_number',
      '  twilio:',
      '    account_sid: deployment:twilio_account_sid',
      '    api_key_sid: deployment:twilio_key_sid',
      '    credential: deployment:twilio',
    ],
    secrets: [
      'connector_credentials:',
      '  twilio: twilio-key',
      'settings:',
      '  phone_number: "+61411111111"',
      '  twilio_account_sid: AC00000000000000000000000000000000',
      '  twilio_key_sid: SK00000000000000000000000000000000',
    ],
  });

  const clock = createFakeClock({ startMs: 5000 });

  const harness: CrashHarness = {
    link: {
      clock,
      workTracker: buildWorkTracker(),
      waitAtFaultPoint: () => Promise.resolve(),
      registerOperation: () => {},
      sendReady: () => {},
    },
    providerURL: 'http://127.0.0.1:9',
    atcURL: null,
    fetchArgv: null,
    googleURL: null,
    googleAPI: null,
    loopGuest: null,
    loopGuestArgv: null,
    stopDescendants: () => {},
  };

  const inputs = await loadServerInputs({
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log: mock<Logger>(),
    harness,
    fetch,
  });

  clock.advance(250);

  const text = inputs.phone?.fake?.deliver({ from: 'Example', body: 'Hello' });

  expect(text?.receivedAt).toBe(5250);
});
