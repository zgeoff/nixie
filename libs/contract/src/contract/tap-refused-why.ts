import { z } from 'zod';

// Why a passkey's answer counted for nothing.
export const tapRefusedWhy = z.enum([
  'malformed',
  'unknown-challenge',
  'lapsed',
  'other-purpose',
  'no-proof',
]);
