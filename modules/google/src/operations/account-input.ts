import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';

export const accountInput = z.strictObject({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE).describe('The ID of the account, such as gac_7k2d.'),
});
