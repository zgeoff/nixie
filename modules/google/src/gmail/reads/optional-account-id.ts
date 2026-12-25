import { field } from '@heynixie/kernel';
import { ACCOUNT_SUBJECT_TYPE } from '../../constants.ts';

export const optionalAccountID = field
  .id(ACCOUNT_SUBJECT_TYPE)
  .exactOptional()
  .describe(
    'The ID of the account to use, such as gac_7k2d. Leave it out while only one account fits. google_list_accounts lists them.',
  );
