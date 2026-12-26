import { pickField } from '../../system/utils/pick-field.ts';

// A revealed card as one line, or null for a value that isn't the JSON of a card.
export function formatCard(value: string): string | null {
  const card = parseJSON(value);
  const parts = ['number', 'expiry', 'code'].map((name) => pickField(card, name));

  return parts.every((part) => typeof part === 'string' && part !== '') ? parts.join(' · ') : null;
}

function parseJSON(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
