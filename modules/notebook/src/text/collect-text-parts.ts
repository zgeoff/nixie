import { countJSONBytes } from './count-json-bytes.ts';

// Cuts a text into parts that each fit the budget. A cut falls at a paragraph break, then a line
// break, then a space, and keeps the break with the part before it, so the parts join to the text as
// written.
export function collectTextParts(text: string, budgetBytes: number): readonly string[] {
  const parts: string[] = [];
  let rest = text;

  while (countJSONBytes(rest) > budgetBytes) {
    const length = getPartLength(rest, budgetBytes);

    parts.push(rest.slice(0, length));

    rest = rest.slice(length);
  }

  return [...parts, rest];
}

function getPartLength(text: string, budgetBytes: number): number {
  const fitting = getLongestFit(text, budgetBytes);
  const start = text.slice(0, fitting);

  for (const separator of ['\n\n', '\n', ' ']) {
    const at = start.lastIndexOf(separator);

    if (at > 0) {
      return at + separator.length;
    }
  }

  return fitting;
}

// The longest start that fits, never empty, and never ending inside a character that takes 2 units.
function getLongestFit(text: string, budgetBytes: number): number {
  let low = 1;
  let high = text.length;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (countJSONBytes(text.slice(0, middle)) <= budgetBytes) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low > 1 && /\p{Surrogate}$/u.test(text.slice(0, low)) ? low - 1 : low;
}
