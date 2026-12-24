import type { TextMatch } from './collect-text-matches.ts';
import { countJSONBytes } from './count-json-bytes.ts';

// The JSON around the text of one match: the braces, the keys, the part number and the comma.
const ENTRY_BYTES = 40;

// Whole matches from the first on, up to the budget, so long words to find can't crowd out the text.
// The first match always stays, cut short when it alone passes the budget, because it names the part
// that a read gives.
export function collectFittingMatches(
  matches: readonly TextMatch[],
  budgetBytes: number,
): readonly TextMatch[] {
  const kept: TextMatch[] = [];
  let spent = 2;

  for (const found of matches) {
    const cost = countJSONBytes(found.text) + ENTRY_BYTES;

    if (spent + cost > budgetBytes) {
      break;
    }

    kept.push(found);

    spent += cost;
  }

  const [first] = matches;

  return kept.length === 0 && first !== undefined
    ? [{ part: first.part, text: buildShortText(first.text, budgetBytes - 2 - ENTRY_BYTES) }]
    : kept;
}

function buildShortText(text: string, budgetBytes: number): string {
  let end = text.length;

  while (end > 0 && countJSONBytes(`${text.slice(0, end)}…`) > budgetBytes) {
    end = Math.floor(end / 2);
  }

  return `${text.slice(0, end).replace(/\p{Surrogate}$/u, '')}…`;
}
