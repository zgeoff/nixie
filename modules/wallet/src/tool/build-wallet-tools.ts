import type { ToolDefinition } from '@heynixie/tools/definition';
import type { WalletContext } from '../types';
import { buildWalletCancelTool } from './build-wallet-cancel-tool';
import type { WalletReadOptions } from './build-wallet-read-tool';
import { buildWalletReadTool } from './build-wallet-read-tool';

// The tools that a model calls on its cards. Both run direct, and neither moves money.
export function buildWalletTools(
  options: WalletReadOptions & { context: WalletContext },
): ToolDefinition[] {
  return [buildWalletReadTool(options), buildWalletCancelTool(options.context)];
}
