import { expect, onTestFinished, test } from 'bun:test';
import { setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { createSandboxAdapter } from '../sandbox/create-sandbox-adapter';
import { buildCleanup } from '../server/build-cleanup';
import { startRenderPart } from './start-render-part';

async function setupTest() {
  const cleanup = buildCleanup();

  onTestFinished(() => cleanup.stop());

  const testRecorder = await setupTestRecorder();

  const adapter = createSandboxAdapter({
    recorder: testRecorder.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: testRecorder.log.writer.dataDir,
    hostEnv: {},
  });

  return { adapter, cleanup };
}

test('it starts no render sandbox for a manifest that holds no render image', async () => {
  const ctx = await setupTest();

  const render = await startRenderPart({
    options: { images: {}, cleanup: ctx.cleanup },
    adapter: ctx.adapter,
  });

  expect(render).toBeNull();
});
