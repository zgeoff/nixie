import { isRecord } from '@zgeoff/std';

export interface RefusalView {
  // The refusal as nixie keeps it, and as the model reads it, with short IDs and times in the zone.
  readonly refusal: unknown;
  readonly shown: unknown;

  // The operation's sentence for a refusal, which the user reads too.
  readonly sentence: string | undefined;

  // The input as the model sent it.
  readonly sentInput: unknown;
}

// Why an operation refused, as a sentence, or null when it has none. A refusal that holds a sentence of
// its own has worded it for the model, such as with the tool to call next. An ID or a time in the
// refusal follows on a line of its own, because no sentence can hold it as the model reads it.
export function renderRefusal(view: RefusalView): string | null {
  const shown = isRecord(view.shown) ? view.shown : {};
  const sentence = pickText(shown['sentence']) ?? pickText(shown['message']) ?? view.sentence;

  if (sentence === undefined) {
    return null;
  }

  const kept = isRecord(view.refusal) ? view.refusal : {};
  const sent = JSON.stringify(view.sentInput ?? null);

  const facts = Object.entries(shown).filter(
    ([name, value]) =>
      typeof value === 'string' && kept[name] !== value && !sent.includes(JSON.stringify(value)),
  );

  return [sentence, ...facts.map(([name, value]) => `${name}: ${String(value)}`)].join('\n');
}

function pickText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
