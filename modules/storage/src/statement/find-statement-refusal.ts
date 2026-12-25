import { parseStatementText } from '../migrations/parse-statement-text.ts';
import { pickStatementRefusal } from '../migrations/pick-statement-refusal.ts';

// Far more than the texts that nixie's own queries compile to. A list of values makes a new text for
// each length, so the texts have no end.
const MAX_TEXTS = 4096;

// Longer than nearly every query, so the kept texts stay under 16 MB.
const MAX_KEPT_LENGTH = 4096;

// The answer for each text checked lately, null for one that may run.
const refusals = new Map<string, string | null>();

// Returns why the store refuses a statement, or null when it may run. A store runs the same few texts
// again and again, and reading one takes longer than a small query, so each text is read once.
export function findStatementRefusal(text: string): string | null {
  const known = refusals.get(text);

  if (known !== undefined) {
    return known;
  }

  const refusal = pickStatementRefusal(parseStatementText(text)) ?? null;

  if (text.length > MAX_KEPT_LENGTH) {
    return refusal;
  }

  if (refusals.size >= MAX_TEXTS) {
    refusals.clear();
  }

  refusals.set(text, refusal);

  return refusal;
}
