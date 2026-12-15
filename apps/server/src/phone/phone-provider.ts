import { phoneTextSource } from '@heynixie/phone';
import type { FeatureProvider } from '../feature/types';

export const phoneProvider: FeatureProvider = {
  textSource: phoneTextSource,
};
