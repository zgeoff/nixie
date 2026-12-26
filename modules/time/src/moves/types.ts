import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import type { FeatureTimers, ReadZone } from '@heynixie/timers';

// What the operations that move one time of a wait reach.
export interface MovePorts {
  readonly due: Pick<FeatureTimers, 'skip' | 'postpone' | 'checkPostpone' | 'readNext'>;

  // Whether whoever acts may stop the wait.
  readonly mayStop: (
    wired: WiredRead,
    waitID: string,
    by: Pick<ActionOrigin, 'actor' | 'cause' | 'mayUse'>,
  ) => Promise<boolean>;
  readonly readZone: ReadZone;
}
