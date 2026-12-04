import type { makeActionScans } from '@heynixie/connectors/computer';
import type { ActionAttempt } from '@heynixie/connectors/connector';
import type { AccountExpectation, AccountToolOptions } from './account-tool-options';

// What an attempt of an account call works from
export interface AttemptRun {
  readonly options: AccountToolOptions;
  readonly attempt: ActionAttempt;

  // the guest's own ID for the tab the call names
  readonly guestTab: string;
  readonly expectation: AccountExpectation;
  readonly scans: ReturnType<typeof makeActionScans>;
}
