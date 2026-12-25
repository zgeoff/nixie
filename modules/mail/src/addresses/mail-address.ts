import { z } from 'zod';
import { MAIL_ADDRESS_PATTERN, MOST_ADDRESS_CHARS, toMailAddress } from './to-mail-address.ts';

const HOW_TO_WRITE =
  'write one address alone, such as sam@example.org, with a domain of other letters in its xn-- form';

// An address as an input takes it. It parses to the one form that everything after it uses.
export const mailAddress = z
  .string()
  .max(MOST_ADDRESS_CHARS)
  .regex(MAIL_ADDRESS_PATTERN, HOW_TO_WRITE)
  .refine((text) => toMailAddress(text) !== null, HOW_TO_WRITE)
  .toLowerCase();
