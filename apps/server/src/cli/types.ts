import type { Command, HostTransport } from '../types';

export interface CommandGroup {
  // Every name the group returns, listed here so the CLI reads them without loading the group
  readonly names: readonly string[];

  // Whether the group's commands take a task ID
  readonly takesTaskID?: true;

  readonly load: (host: HostTransport) => Promise<readonly (readonly [string, Command])[]>;
}
