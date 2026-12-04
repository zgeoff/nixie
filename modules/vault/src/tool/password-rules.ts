import { z } from 'zod';

export const minPasswordLength = 8;
export const maxPasswordLength = 64;
export const defaultPasswordLength = 24;

// The site's stated rules for a password it takes. Without them the password has 24 characters with
// symbols.
export const passwordRulesSchema = z.object({
  maxLength: z.number().int().optional(),
  symbols: z.boolean().optional(),
});

export type PasswordRules = z.infer<typeof passwordRulesSchema>;

// Whether the rules ask for a length that nixie never makes
export function hasBadRules(rules: PasswordRules | undefined): boolean {
  const maxLength = rules?.maxLength;

  return (
    maxLength !== undefined && (maxLength < minPasswordLength || maxLength > maxPasswordLength)
  );
}
