import { field } from '@heynixie/kernel';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';

// Which account a tool uses, for a call that names no item.
export const accountIDInput = field
  .id(ACCOUNT_SUBJECT_TYPE)
  .exactOptional()
  .describe(
    'The ID of the account to use, such as gac_7k2d. Leave it out while only one account fits. google_list_accounts lists them.',
  );
