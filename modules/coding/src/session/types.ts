import type { Definitions, Log } from '@heynixie/log/records';

export interface NamesContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
}
