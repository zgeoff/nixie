import { z } from 'zod';

// The `wallet` section of the deployment config. Without it nixie has no wallet, and the vault only
// keeps the card entries it holds. The section needs the vault and the computer.
export const walletConfigSchema = z.strictObject({
  // what the bank charges to convert a purchase in another currency, as a fraction of the amount;
  // nixie adds it to the converted amount that a card budget counts
  conversion_margin: z.number().min(0).max(1).default(0.03),
});

export type WalletConfig = z.output<typeof walletConfigSchema>;
