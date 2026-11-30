import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Log, LogRecord } from '@heynixie/log/records';
import { logProjections, readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildSandboxRecorder } from '../sandbox/build-sandbox-recorder';
import { sandboxesProjection } from '../sandbox/sandboxes-projection';
import type { SandboxEvent, SandboxRecorder } from '../types';

export interface TestRecorder {
  readonly log: Log;
  readonly recorder: SandboxRecorder;
  readonly writeEvents: (events: readonly SandboxEvent[]) => Promise<void>;
  readonly readSandboxRecords: () => Promise<readonly LogRecord[]>;
}

export async function setupTestRecorder(): Promise<TestRecorder> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-sandbox-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log: Log = { writer, deploymentKey, projections: [...logProjections, sandboxesProjection] };

  const recorder = buildSandboxRecorder({
    log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  });

  return {
    log,
    recorder,
    writeEvents: makeEventWriter(recorder),
    readSandboxRecords: makeRecordReader(log),
  };
}

function makeEventWriter(recorder: SandboxRecorder): TestRecorder['writeEvents'] {
  return async (events) => {
    for (const event of events) {
      await recorder.write(event);
    }
  };
}

function makeRecordReader(log: Log): TestRecorder['readSandboxRecords'] {
  return async () => {
    const entries = await readRecords(log, { afterSequence: 0 });

    return entries
      .map((entry) => entry.record)
      .filter((record) => record.kind.startsWith('sandbox.'));
  };
}
