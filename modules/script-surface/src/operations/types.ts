import type { OwnThreads, Threads } from '@heynixie/threads';
import type { endedMessage } from '../outcome/ended-message.ts';
import type { settledMessage } from '../outcome/settled-message.ts';
import type { ScriptWatch } from '../watch/create-script-watch.ts';
import type { startMessage } from './start-message.ts';

export interface ScriptPorts {
  // Whether nixie has a place to run a script.
  readonly canRun: boolean;
  readonly work: OwnThreads;
  readonly messages: Threads<{
    readonly start: typeof startMessage;
    readonly ended: typeof endedMessage;
    readonly settled: typeof settledMessage;
  }>;
  readonly watch: ScriptWatch;
}
