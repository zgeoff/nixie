import type { OwnModelDraft, RatesDraft } from './types.ts';

// The form's fields before the user types anything of a model.
export function buildEmptyModelDraft(): OwnModelDraft {
  const rates: RatesDraft = {
    input: '',
    output: '',
    cachedInput: '',
    cacheWrite: '',
    cacheWrite1h: '',
  };

  return {
    contextWindow: '',
    efforts: ['medium'],
    usual: 'medium',
    rates,
    longRates: rates,
    overTokens: '',
    pictures: 'unknown',
    pictureCount: '',
    pictureMebibytes: '',
    canLoadTools: false,
  };
}
