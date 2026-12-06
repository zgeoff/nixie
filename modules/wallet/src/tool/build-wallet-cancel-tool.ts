import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { writeCancelledPurchase } from '../store/write-cancelled-purchase';
import type { WalletContext } from '../types';
import { walletDeclarations } from './wallet-declarations';
import { walletToolNames } from './wallet-tool-names';

// wallet.cancel: marks one repeating purchase as cancelled in nixie's own record. It cancels
// nothing at the merchant, so the assistant calls it after it cancelled the purchase on the site.
export function buildWalletCancelTool(context: WalletContext): ToolDefinition {
  return defineTool({
    name: walletToolNames.cancel,
    description:
      'Marks a repeating purchase as cancelled in your own records, so wallet.read stops ' +
      'listing it. Use it after you cancelled the subscription on the merchant’s site. It ' +
      'cancels nothing at the merchant. It refuses a purchase that does not repeat.',
    input: z.strictObject({
      purchase: z
        .string()
        .describe('The ID of the purchase, as wallet.read shows it, such as pq3z8w1n5v.'),
    }),
    output: z.strictObject({ purchase: z.string(), cancelledAt: z.string() }),
    declaration: walletDeclarations.cancel,
    execution: 'direct',
    run: async (call) => {
      const input = call.input;

      const cancelled = await writeCancelledPurchase(context, input.purchase);

      if (cancelled.kind === 'unknown') {
        return {
          status: 'error',
          message: `UNKNOWN_PURCHASE: no purchase has the ID ${input.purchase}`,
        };
      }

      if (cancelled.kind === 'not_repeating') {
        return {
          status: 'error',
          message: `NOT_REPEATING: the purchase ${input.purchase} does not repeat`,
        };
      }

      const cancelledAt = new Date(cancelled.at).toISOString();

      return {
        status: 'ok',
        result: { purchase: input.purchase, cancelledAt },
        record: { purchase: input.purchase, cancelledAt },
      };
    },
  });
}
