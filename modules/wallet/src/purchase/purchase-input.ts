import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const purchaseInput = z.strictObject({
  purchaseID: field
    .id('wallet.purchase')
    .describe('The ID of the purchase, such as pur_3n8t, as wallet_read gives it.'),
});
