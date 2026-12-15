import { renderOutsideText } from './render-outside-text';

// A result of one text field reads as that text, and any other result as its JSON. `limit` cuts
// that text before the fence goes round it.
export function renderOutsideResult(
  result: Readonly<Record<string, unknown>>,
  mint: () => string,
  limit: (body: string) => string = keepWhole,
): string {
  const keys = Object.keys(result);
  const text = result['text'];
  const body = keys.length === 1 && typeof text === 'string' ? text : JSON.stringify(result);

  return renderOutsideText(limit(body), mint);
}

function keepWhole(body: string): string {
  return body;
}
