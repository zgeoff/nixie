import { isOneOf } from '@zgeoff/std';
import { EFFORTS, MEBIBYTE } from './constants.ts';
import type { OwnModelDraft, OwnRates, RatesDraft, ShownModel } from './types.ts';

// The form's fields for a model that the page shows, or empty ones for a new model.
export function toOwnModelDraft(model: ShownModel | null): OwnModelDraft {
  const efforts = (model?.efforts ?? []).filter((effort) => isOneOf(effort, EFFORTS));
  const longPrompt = model?.prices?.longPrompt;
  const pictures = model?.pictures;
  const mebibytes = pictures ? pictures.bytes / MEBIBYTE : undefined;

  return {
    contextWindow: toText(model?.contextWindow),
    efforts: efforts.length === 0 ? ['medium'] : efforts,
    usual: efforts[0] ?? 'medium',
    rates: toRatesDraft(model?.prices),
    longRates: toRatesDraft(longPrompt),
    overTokens: toText(longPrompt?.overTokens),
    pictures: pickPictures(pictures),
    pictureCount: toText(pictures?.count),
    pictureMebibytes: toText(mebibytes),
    canLoadTools: model?.canLoadTools ?? false,
  };
}

function toText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

const NO_RATES: RatesDraft = {
  input: '',
  output: '',
  cachedInput: '',
  cacheWrite: '',
  cacheWrite1h: '',
};

function toRatesDraft(rates: OwnRates | null | undefined): RatesDraft {
  return rates === null || rates === undefined
    ? NO_RATES
    : {
        input: toText(rates.input),
        output: toText(rates.output),
        cachedInput: toText(rates.cachedInput),
        cacheWrite: toText(rates.cacheWrite),
        cacheWrite1h: toText(rates.cacheWrite1h),
      };
}

function pickPictures(pictures: ShownModel['pictures']): OwnModelDraft['pictures'] {
  if (pictures === undefined) {
    return 'unknown';
  }

  return pictures === null ? 'none' : 'some';
}
