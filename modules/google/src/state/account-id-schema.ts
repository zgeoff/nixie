import { field } from '@heynixie/kernel';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';

export const accountIDSchema = field.id(ACCOUNT_SUBJECT_TYPE);
