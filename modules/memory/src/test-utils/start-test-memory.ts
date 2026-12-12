import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Clock } from '@heynixie/clock';
import type {
  ErasureHandle,
  ErasureRunnerControl,
  ErasureSessionCause,
} from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import type { KyselyPlugin } from 'kysely';
import type { ExpiryRequest } from '../expiry/build-expiry-erasable';
import type { MemoryIndexConfig } from '../index-block/default-index-settings';
import type { LogIndex } from '../log/start-log-index';
import type { StartedMemoryStore } from '../memory/start-memory-store';
import type { TurnMemorySettings } from '../turn/types';
import type { MemoryContext, SemanticSearch } from '../types';
import type { MomentDestroy, MomentTarget } from '../utils/moment-context';
import { startTestStore } from './start-test-store';

export interface TestMemory {
  readonly dataDir: string;
  readonly deploymentKey: CryptoKey;
  readonly writer: Writer;
  readonly log: Log;
  readonly store: StartedMemoryStore;
  readonly runner: ErasureRunnerControl;
  readonly expiry: ErasureHandle<ExpiryRequest>;

  // each call that the erasure runner made to its stand-in effects, in order
  readonly effectCalls: readonly string[];

  // the log index that a moment's destroy cleans, or null without hasLogIndex
  readonly logIndex: LogIndex | null;

  // a destroy that runs to its end, as a route's does
  readonly destroyMoment: (target: MomentTarget) => Promise<MomentDestroy>;
  readonly defer: (cleanup: () => Promise<void>) => void;
}

export interface TestMemoryOptions {
  // starts a log index that the store cleans on a destroy
  readonly hasLogIndex?: boolean;

  readonly cleanupSessions?: (cause: ErasureSessionCause) => Promise<void>;

  readonly definitions?: MemoryContext['definitions'];

  readonly clock?: Pick<Clock, 'now'>;

  readonly ownerName?: string;

  readonly logClock?: Clock;

  readonly semanticSearch?: SemanticSearch;

  readonly index?: Partial<MemoryIndexConfig>;

  readonly turn?: TurnMemorySettings;

  readonly keyStoreBusyTimeoutMs?: number;

  // the pinned core's budget, read at each check, so a test can set it after it writes its items
  readonly readPinnedCoreBudget?: () => number;

  // a plugin on the log's database, which the store reads and writes through
  readonly dbPlugin?: KyselyPlugin;
}

export async function startTestMemory(options: TestMemoryOptions = {}): Promise<TestMemory> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-memory-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const wiring = {
    dataDir,
    deploymentKey,
    defer: (cleanup: () => Promise<void>) => {
      stack.defer(cleanup);
    },
  };

  const started = await startTestStore(wiring, options);

  return { ...wiring, ...started };
}
