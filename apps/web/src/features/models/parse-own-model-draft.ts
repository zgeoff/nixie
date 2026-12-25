import { MEBIBYTE } from './constants.ts';
import type { OwnModel, OwnModelDraft, OwnRates, RatesDraft } from './types.ts';

// The model that the fields describe, or what the user has to put right first.
export function parseOwnModelDraft(
  draft: OwnModelDraft,
): { readonly model: OwnModel } | { readonly issue: string } {
  const contextWindow = parseCount(draft.contextWindow, 1000);

  if (contextWindow === null) {
    return { issue: 'Give the context window in tokens, such as 256000.' };
  }

  if (draft.efforts.length === 0) {
    return { issue: 'Pick at least one effort.' };
  }

  const prices = parseRates(draft.rates);
  const longPrompt = parseRates(draft.longRates);
  const overTokens = parseCount(draft.overTokens, 1);
  const hasLongPrompt = draft.overTokens !== '' || longPrompt !== null;

  if (prices === undefined || longPrompt === undefined) {
    return { issue: 'Give the input and the output price, each as a number of dollars.' };
  }

  if (hasLongPrompt && (prices === null || longPrompt === null || overTokens === null)) {
    return {
      issue: 'A price for long prompts needs the usual price, and where a long one starts.',
    };
  }

  const count = parseCount(draft.pictureCount, 1);
  const mebibytes = Number(draft.pictureMebibytes);

  if (draft.pictures === 'some' && (count === null || !(mebibytes > 0 && mebibytes <= 24))) {
    return { issue: 'Say how many pictures it takes, and up to 24 MiB for all of them.' };
  }

  return {
    model: {
      contextWindow,
      efforts: [
        ...draft.efforts.filter((effort) => effort === draft.usual),
        ...draft.efforts.filter((effort) => effort !== draft.usual),
      ],
      ...(prices === null
        ? {}
        : {
            prices: {
              ...prices,
              ...(longPrompt === null || overTokens === null
                ? {}
                : { longPrompt: { ...longPrompt, overTokens } }),
            },
          }),
      ...(draft.pictures === 'none' ? { pictures: null } : {}),
      ...(draft.pictures === 'some' && count !== null
        ? { pictures: { count, bytes: Math.floor(mebibytes * MEBIBYTE) } }
        : {}),
      canLoadTools: draft.canLoadTools,
    },
  };
}

function parseCount(text: string, least: number): number | null {
  const count = Number(text);

  return Number.isInteger(count) && count >= least ? count : null;
}

// null when every field is empty, and undefined when they make no price.
function parseRates(draft: RatesDraft): OwnRates | null | undefined {
  if (Object.values(draft).every((text) => text.trim() === '')) {
    return null;
  }

  const input = parseDollars(draft.input);
  const output = parseDollars(draft.output);
  const cachedInput = parseDollars(draft.cachedInput);
  const cacheWrite = parseDollars(draft.cacheWrite);
  const cacheWrite1h = parseDollars(draft.cacheWrite1h);
  const isValid = [cachedInput, cacheWrite, cacheWrite1h].every((rate) => !Number.isNaN(rate));

  if (input === null || output === null || Number.isNaN(input + output) || !isValid) {
    return undefined;
  }

  return {
    input,
    output,
    ...(cachedInput === null ? {} : { cachedInput }),
    ...(cacheWrite === null ? {} : { cacheWrite }),
    ...(cacheWrite1h === null ? {} : { cacheWrite1h }),
  };
}

// null for an empty field, and NaN for text that is no price.
function parseDollars(text: string): number | null {
  if (text.trim() === '') {
    return null;
  }

  const dollars = Number(text);

  return Number.isFinite(dollars) && dollars >= 0 ? dollars : Number.NaN;
}
