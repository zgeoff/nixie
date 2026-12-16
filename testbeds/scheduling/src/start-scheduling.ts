import { install, start } from '@heynixie/core';
import type { Clock, Running } from '@heynixie/core';
import { openLocalKeyRing } from '@heynixie/events';
import { scheduling } from '@heynixie/scheduling';
import type { DueHandler } from '@heynixie/scheduling';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { buildProbeFeature } from './build-probe-feature.ts';
import type { ProbeOperations } from './build-probe-feature.ts';

export interface StartSchedulingOptions {
  readonly path: string;
  readonly rootKey: Uint8Array;
  readonly clock: Clock;
  readonly handlers: Readonly<Record<string, DueHandler>>;

  // Plan order of the two features, to show the order changes nothing.
  readonly schedulingFirst?: boolean;
}

// Installs the store on first use, then starts core with the probe and scheduling on a real
// SQLite file, and every probe operation allowed.
export async function startScheduling(
  options: StartSchedulingOptions,
): Promise<Running<ProbeOperations>> {
  const probe = buildProbeFeature();
  const timed = scheduling({ handlers: options.handlers, everyMs: 1000 });

  const features =
    options.schedulingFirst === true ? ([timed, probe] as const) : ([probe, timed] as const);

  const keyRing = openLocalKeyRing(options.rootKey);
  const opened = openSqliteStore(options.path);

  if (opened.kind !== 'opened') {
    throw new Error(`the test store did not open: ${opened.kind}`);
  }

  const installed = install({ store: opened.store, keyRing, features, clock: options.clock }, [
    { role: 'owner' },
  ]);

  opened.store.close();

  if (installed.kind === 'refused' && installed.reason !== 'already-installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const started = await start(async (scope) => {
    const store = await scope.open('store', () => {
      const reopened = openSqliteStore(options.path);

      if (reopened.kind !== 'opened') {
        throw new Error(`the test store did not open: ${reopened.kind}`);
      }

      return reopened.store;
    });

    return {
      store,
      keyRing,
      features,
      clock: options.clock,
      policy: {
        'probe.arm': allow,
        'probe.arm-many': allow,
        'probe.cancel': allow,
        'probe.erase': allow,
        'probe.erase-event': allow,
        'probe.timer': allow,
        'probe.deliveries': allow,
      },
    };
  });

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}

function allow() {
  return { kind: 'allow' } as const;
}
