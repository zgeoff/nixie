import { z } from 'zod';
import { MAIL_ADDRESS_PATTERN, MOST_ADDRESS_CHARS } from './to-mail-address.ts';

// An address as an input takes it. It parses to the one form that everything after it uses.
export const mailAddress = z
  .string()
  .max(MOST_ADDRESS_CHARS)
  .regex(
    MAIL_ADDRESS_PATTERN,
    'write one address alone, such as sam@example.org, with a domain of other letters in its xn-- form',
  )
  .toLowerCase();
