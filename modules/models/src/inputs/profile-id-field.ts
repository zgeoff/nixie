import { z } from 'zod';
import { PROFILE_ID_PATTERN } from '../constants.ts';

export const profileIDField = z
  .string()
  .regex(PROFILE_ID_PATTERN, 'a profile ID is a lowercase slug')
  .describe('The profile ID, a lowercase slug such as daily or deep-work.');
