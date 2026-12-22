import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnValueSet } from '@heynixie/credentials';
import { buildStubSandboxes, setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { loadSandboxManifest } from '../sandbox/load-sandbox-manifest';
import { pickNeededImages } from '../sandbox/pick-needed-images';
import { buildCleanup } from '../server/build-cleanup';
import { createTestClient } from '../test-utils/create-test-client';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { writeBootFiles } from '../test-utils/write-boot-files';
import type { AnyPartDeclaration } from '../types';
import { createVaultSlot } from '../vault/create-vault-slot';
import { listImageNeeds } from './list-image-needs';
import { serverPartDeclarations } from './server-part-declarations';
import type { ServerPartValues } from './server-part-values';
import { startCodeRunPart } from './start-code-run-part';
import { startWebFetchPart } from './start-web-fetch-part';
import { toolPartDeclarations } from './tool-part-declarations';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-tool-parts-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const files = await writeBootFiles(directory, 'http://127.0.0.1:9', { config: [], secrets: [] });
  const config = await loadDeploymentConfig(files.configPath);
  const images = await loadSandboxManifest(files.manifestPath);

  const webFetch = toolPartDeclarations.find((declaration) => declaration.name === 'web_fetch');

  invariant(webFetch !== undefined, 'the tool parts hold a web_fetch part');

  const sandboxes = buildStubSandboxes();
  const cleanup = buildCleanup();

  // onTestFinished runs its callbacks first in, first out, so the web fetch stops while the
  // recorder's writer still runs.
  onTestFinished(() => cleanup.stop());

  const testRecorder = await setupTestRecorder();

  const startWebFetch = (declarations: readonly AnyPartDeclaration<ServerPartValues>[]) =>
    startWebFetchPart({
      options: {
        sandbox: { adapter: 'test' },
        config,
        images: pickNeededImages(images, listImageNeeds(config, declarations)),
        cleanup,
        log: () => {},
        secrets: { ownValues: createOwnValueSet() },
        vaultSlot: createVaultSlot(),
      },
      adapter: sandboxes.adapter,
      log: testRecorder.log,
      clock: createFakeClock(),
    });

  const startCodeRun = (declarations: readonly AnyPartDeclaration<ServerPartValues>[]) =>
    startCodeRunPart({
      options: {
        config,
        images: pickNeededImages(images, listImageNeeds(config, declarations)),
        log: () => {},
      },
      adapter: sandboxes.adapter,
      log: testRecorder.log,
      readInForce: () => null,
    });

  return {
    sandboxes,
    startCodeRun,
    codeImageName: images.code?.name,
    fetchImageName: images.fetch?.name,
    startWebFetch,
    webFetchWithoutImages: { name: webFetch.name, needs: webFetch.needs, start: webFetch.start },
  };
}

test('it creates the fetch sandbox from the fetch image that the real declarations pick', async () => {
  const ctx = await setupTest();
  const started = await ctx.startWebFetch(serverPartDeclarations);

  invariant(ctx.fetchImageName !== undefined, 'the test manifest holds a fetch image');

  await started.readSkillPage('https://example.com/skills/SKILL.md').catch(() => null);

  expect(ctx.sandboxes.created.map((spec) => [spec.kind, spec.image])).toStrictEqual([
    ['fetch', ctx.fetchImageName],
  ]);
});

test('it fails to start the web fetch part when its declaration names no image', async () => {
  const ctx = await setupTest();

  const others = serverPartDeclarations.filter((declaration) => declaration.name !== 'web_fetch');
  const withoutImages = [...others, ctx.webFetchWithoutImages];

  await expect(ctx.startWebFetch(withoutImages)).rejects.toThrow(
    'the sandbox manifest holds no fetch image',
  );
});

test('it starts the code run part with the code image that the real declarations pick', async () => {
  const ctx = await setupTest();
  const started = await ctx.startCodeRun(serverPartDeclarations);

  invariant(ctx.codeImageName !== undefined, 'the test manifest holds a code image');

  expect(started.tool.name).toBe('code.run');
});

test('it fails to start the code run part when its declaration names no image', async () => {
  const ctx = await setupTest();

  const others = serverPartDeclarations.filter((declaration) => declaration.name !== 'code_run');

  expect(() => ctx.startCodeRun(others)).toThrow('the sandbox manifest holds no code image');
});

test('it offers prompt.read and prompt.edit to the conversation guest when the definitions export is configured', async () => {
  const nixie = await startInProcessNixie({
    extraDefinitions: [
      'export: { repository: harbour/definitions, api_url: "https://127.0.0.1:9" }',
    ],
    extraSecrets: ['definitions_export_token: token-a'],
  });

  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).toIncludeAllMembers(['prompt.read', 'prompt.edit']);
});

test('it offers prompt.read alone to the conversation guest when no definitions export is configured', async () => {
  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).toContain('prompt.read');
  expect(names).not.toContain('prompt.edit');
});

test('it keeps every tool module away from what retries an action or sets its outcome', async () => {
  const root = join(import.meta.dir, '..', '..', '..', '..');

  const writers =
    /writeUnknownAnswer|createApprovedAction|failHeldAction|writeUnknownOutcomes|runActionAttempt|runReconcileCheck/u;

  const reachers: string[] = [];

  for await (const path of new Bun.Glob('{modules,adapters}/*/src/**/*.ts').scan({ cwd: root })) {
    const isSource = !path.endsWith('.test.ts') && !path.includes('/test-utils/');
    const isActionCode = /^modules\/(?:actions|api|policy)\//u.test(path);

    if (isSource && !isActionCode) {
      const text = await Bun.file(join(root, path)).text();

      if (text.includes('ToolDefinition') && writers.test(text)) {
        reachers.push(path);
      }
    }
  }

  expect(reachers).toStrictEqual([]);
});
