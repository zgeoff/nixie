import { field } from '@heynixie/kernel';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';

// Which account a tool uses, for a call that names no item.
export const accountIDInput = field
  .id(ACCOUNT_SUBJECT_TYPE)
  .exactOptional()
  .describe(
    'The Google account to use, as the accountID that google_list_accounts returns. Leave it out while only one account fits.',
  );
