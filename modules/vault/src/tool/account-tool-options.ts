import type { ComputerToolOptions } from '@heynixie/connectors/computer';
import type { VaultService } from '../vault-service';

// What an account tool checked when it prepared a call, and its action finds again when it runs
export interface AccountExpectation {
  readonly origin: string;
  readonly url: string;

  // the entry's version when the call was prepared, which the approval covers
  readonly version: number;
}

export interface AccountToolOptions {
  readonly service: Pick<
    VaultService,
    'readEntryFacts' | 'readEntryLabel' | 'readEntries' | 'fillEntry' | 'addOrigin' | 'guard'
  >;

  // what the computer's own tools run on
  readonly computer: ComputerToolOptions;

  // the name the assistant knows its owner by
  readonly ownerName: string;

  // whether the assistant has a mailbox, which its message on a failed sign-in depends on
  readonly isMailOn: boolean;

  // the expectation of each prepared call, by the hash its action is queued under
  readonly expectations: Map<string, AccountExpectation>;
}
