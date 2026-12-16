import type { ActionConnector } from '@heynixie/connectors/connector';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { runPayAttempt } from '../pay/run-pay-attempt';
import type { HeldPayment, PayExpectation, PayToolOptions } from '../pay/types';
import type { WalletContext } from '../types';
import { buildWalletCancelTool } from './build-wallet-cancel-tool';
import { buildWalletPayTool } from './build-wallet-pay-tool';
import type { WalletReadOptions } from './build-wallet-read-tool';
import { buildWalletReadTool } from './build-wallet-read-tool';

export type WalletToolInputs = WalletReadOptions & {
  readonly context: WalletContext;

  // what wallet.pay needs to pay; without it the wallet offers no payment tool
  readonly pay?: Omit<PayToolOptions, 'context' | 'expectations' | 'paying'>;
};

export interface WalletTools {
  readonly tools: readonly ToolDefinition[];

  // runs the approved calls of wallet.pay; absent when the wallet offers no payment tool
  readonly connector: ActionConnector | null;
}

// The tools that a model calls on its cards: 2 that run direct and move no money, and wallet.pay,
// which is queued, with the connector that runs its approved calls.
export function buildWalletTools(inputs: WalletToolInputs): WalletTools {
  const direct = [buildWalletReadTool(inputs), buildWalletCancelTool(inputs.context)];

  if (inputs.pay === undefined) {
    return { tools: direct, connector: null };
  }

  const options: PayToolOptions = {
    ...inputs.pay,
    context: inputs.context,
    expectations: new Map<string, PayExpectation>(),
    paying: new Map<string, HeldPayment>(),
  };

  return {
    tools: [...direct, buildWalletPayTool(options)],
    connector: { reconcile: { kind: 'none' }, run: (attempt) => runPayAttempt(options, attempt) },
  };
}
