import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { writeCancelledPurchase } from '../store/write-cancelled-purchase';
import type { WalletContext } from '../types';
import { walletDeclarations } from './wallet-declarations';
import { walletToolNames } from './wallet-tool-names';

const inputSchema = z.strictObject({ purchase: z.string() });

// wallet.cancel: marks one repeating purchase as cancelled in nixie's own record. It cancels
// nothing at the merchant, so the assistant calls it after it cancelled the purchase on the site.
export function buildWalletCancelTool(context: WalletContext): ToolDefinition {
  return {
    name: walletToolNames.cancel,
    description:
      'Marks a repeating purchase as cancelled in your own records, so wallet.read stops ' +
      'listing it. Use it after you cancelled the subscription on the merchant’s site. It ' +
      'cancels nothing at the merchant. It refuses a purchase that does not repeat.',
    input: {
      type: 'object',
      properties: {
        purchase: {
          type: 'string',
          description: 'The ID of the purchase, as wallet.read shows it, such as pq3z8w1n5v.',
        },
      },
      required: ['purchase'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { purchase: { type: 'string' }, cancelledAt: { type: 'string' } },
      required: ['purchase', 'cancelledAt'],
      additionalProperties: false,
    },
    declaration: walletDeclarations.cancel,
    execution: 'direct',
    run: async (call) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const cancelled = await writeCancelledPurchase(context, parsed.data.purchase);

      if (cancelled.kind === 'unknown') {
        return {
          status: 'error',
          message: `UNKNOWN_PURCHASE: no purchase has the ID ${parsed.data.purchase}`,
        };
      }

      if (cancelled.kind === 'not_repeating') {
        return {
          status: 'error',
          message: `NOT_REPEATING: the purchase ${parsed.data.purchase} does not repeat`,
        };
      }

      const cancelledAt = new Date(cancelled.at).toISOString();

      return {
        status: 'ok',
        result: { purchase: parsed.data.purchase, cancelledAt },
        record: { purchase: parsed.data.purchase, cancelledAt },
      };
    },
  };
}
