import { z } from 'zod';
import type { ModelChoice } from '../../types.ts';

export const requestAccount = z
  .object({
    connectionID: z.string(),
    grantID: z.string(),
    accountPurpose: z.string(),
    priceBasis: z.string(),
  })
  .nullable();

export function toRequestAccount(choice: ModelChoice) {
  const connectionID = choice.connectionID;
  const grantID = choice.grantID;
  const accountPurpose = choice.accountPurpose;
  const priceBasis = choice.priceBasis;

  return connectionID === undefined ||
    grantID === undefined ||
    accountPurpose === undefined ||
    priceBasis === undefined
    ? null
    : { connectionID, grantID, accountPurpose, priceBasis };
}
