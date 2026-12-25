import { z } from 'zod';

// The one form of a number that nixie takes: a plus, the country, and digits alone. The rules, the card
// and the provider then all see the same text.
const PHONE_NUMBER = /^\+[1-9]\d{6,14}$/u;

export const phoneNumber = z
  .string()
  .regex(
    PHONE_NUMBER,
    'write the number as a plus, the country code and the digits, with nothing between them, such as +15550100001',
  );
