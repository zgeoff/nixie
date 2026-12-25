import type { AgentModel } from '@heynixie/agent';
import type { Log, WiredPort, WiredTx } from '@heynixie/kernel';

export type NotePriced = NonNullable<AgentModel<never>['onRequestPriced']>;

export interface NotePorts {
  // What this feature writes of a request that ended.
  readonly noteRequestEnded: NotePriced;
  readonly runRecorder: WiredPort<[record: (wired: WiredTx) => Promise<void>], string | null>;
}

export interface NotePricedOptions {
  // Hears each request's end after models has kept its own note of it. When it throws, its writes are
  // undone, the note stays, and the log says why.
  readonly onRequestPriced?: NotePriced;
  readonly log: Log;
}

// Tells of a request's end to this feature, then to the distribution. The agent undoes everything a
// hook wrote when it throws, so a throw of the distribution's ends here.
export function makeNotePriced(ports: NotePorts, options: NotePricedOptions): NotePriced {
  const onRequestPriced = options.onRequestPriced;

  return async (wired, end) => {
    await ports.noteRequestEnded(wired, end);

    if (onRequestPriced === undefined) {
      return;
    }

    const failure = await ports.runRecorder(wired, (inner) => onRequestPriced(inner, end));

    if (failure !== null) {
      options.log(
        'models.hook_failed',
        { hook: 'onRequestPriced', requestID: end.requestID, error: failure },
        'warn',
      );
    }
  };
}
