import type { Clock } from '@heynixie/clock';
import { systemClock } from '@heynixie/clock';
import type { Destination, Refused, StartRefusalCode } from '@heynixie/handoff/runtime';
import { buildReminderOperations, startWorkingCopy } from '@heynixie/handoff/runtime';
import { registerRecordTopics } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import { makeLogger } from '@heynixie/logger';
import { buildHistoryOperations } from './build-history-operations';
import { decideHeadlessCall } from './decide-headless-call';
import { headlessRecordTopicMaps } from './headless-record-topic-maps';
import type { Host } from './start-host';
import { startHost } from './start-host';

export interface HeadlessConfig {
  // the working copy that a committed takeover made
  readonly dataDir: string;

  // base64 of the 32-byte deployment key
  readonly keyFile: string;

  // the time between delivery passes, 20 seconds by default
  readonly everyMs?: number;
}

export interface HeadlessDeps {
  readonly destination: Destination;
  readonly clock?: Clock;
  readonly logger?: Logger;
}

// stop also stops the writer, once the host has drained
export type Headless = Host;

export type Started =
  | { readonly kind: 'running'; readonly host: Headless }
  | Refused<StartRefusalCode>;

const defaultEveryMs = 20_000;

// The standard headless distribution: v1's writer on the working copy, the reminder operations and
// their delivery pass, the operator's history read, and the operator policy. The caller starts it;
// nothing in nixie starts it on its own.
export async function startHeadless(config: HeadlessConfig, deps: HeadlessDeps): Promise<Started> {
  const clock = deps.clock ?? systemClock;

  const opened = await startWorkingCopy({
    dataDir: config.dataDir,
    keyFile: config.keyFile,
    clock,
  });

  if (opened.kind === 'refused') {
    return opened;
  }

  for (const topics of headlessRecordTopicMaps) {
    registerRecordTopics(opened.writer, topics);
  }

  const reminders = buildReminderOperations({ log: opened.log, destination: deps.destination });

  const host = startHost({
    operations: { ...reminders.operations, ...buildHistoryOperations({ log: opened.log }) },
    policy: decideHeadlessCall,
    pass: { everyMs: config.everyMs ?? defaultEveryMs, run: reminders.runPass },
    clock,
    logger: deps.logger ?? makeLogger(),
  });

  return {
    kind: 'running',
    host: {
      ...host,
      stop: async () => {
        await host.stop();
        await opened.writer.stop();
      },
    },
  };
}
