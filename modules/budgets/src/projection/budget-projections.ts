import type { Projection } from '@heynixie/log/records';
import { budgetChargesProjection } from './budget-charges-projection';
import { ledgerProjection } from './ledger-projection';

// The ledger folds before the charges: a credit reads its charge's row before the charges
// projection marks it.
export const budgetProjections: readonly Projection[] = [ledgerProjection, budgetChargesProjection];
