import { z } from 'zod';
import { destinationKeywords, isDestinationKeyword } from './destination-keywords';

export const destinationPatternSchema = z
  .string()
  .regex(/^\S+$/u, 'a pattern holds no spaces')
  .describe('Exact text, or a pattern whose only wildcard is *, which matches any run of text');

// A rule's destinations also take the keywords. A pattern that starts with @ and is no keyword is
// refused, so a misspelled keyword never reads as text that matches nothing.
export const ruleDestinationSchema = destinationPatternSchema.refine(
  (pattern) => !pattern.startsWith('@') || isDestinationKeyword(pattern),
  {
    error: (issue) => `${String(issue.input)} is no keyword: use ${destinationKeywords.join(', ')}`,
  },
);
