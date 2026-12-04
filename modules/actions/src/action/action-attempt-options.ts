import type { ConnectorLookup } from '@heynixie/connectors/connector';
import type { ProposalConfig } from '@heynixie/proposals';
import type { AdmitTool } from '../types';
import type { AttemptCheck } from './attempt-check';

export interface ActionAttemptOptions {
  readonly connectors: ConnectorLookup;
  readonly leaseMs: number;

  // Decides the action again before each attempt. With none, every attempt goes ahead.
  readonly checkAttempt?: AttemptCheck;

  // The tool name prefixes whose actions wait, read again when an attempt starts.
  readonly readHeldToolPrefixes?: () => readonly string[];

  // admits each attempt's call past a hold, as the start's transaction ends
  readonly admitTool?: AdmitTool;

  // Runs when an attempt of an action ends, whatever its end, so a secret that only the attempt held
  // goes with it.
  readonly onAttemptEnd?: (actionID: string) => void;

  // the lapse of each family, which a proposal that holds an action takes
  readonly proposalConfig?: ProposalConfig | undefined;
}
