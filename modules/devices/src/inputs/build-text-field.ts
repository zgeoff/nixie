import { z } from 'zod';

// A required text field: present, not blank, and no longer than the limit, with one issue for any
// way it fails.
export function buildTextField(maxLength: number, issue: string) {
  return z
    .string({ error: issue })
    .refine((value) => value.trim() !== '' && value.length <= maxLength, { error: issue });
}
