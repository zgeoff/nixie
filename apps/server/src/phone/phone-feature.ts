import {
  phoneRecordTopics,
  phoneSendClaimsProjection,
  phoneTextSource,
  phoneTextsProjection,
} from '@heynixie/phone';
import { buildFeature } from '../feature/build-feature';
import { startPhonePart } from './start-phone-part';

export const phoneFeature = buildFeature(
  {
    id: 'phone',
    isEnabled: (config) => config.phone !== undefined,
    history: { projections: [phoneTextsProjection, phoneSendClaimsProjection] },
    topics: phoneRecordTopics,
    early: { textSource: phoneTextSource },
    start: (...args: Parameters<typeof startPhonePart>) => Promise.resolve(startPhonePart(...args)),
    contribute: (phone) => ({
      buildTools: () => ({ group: 'communications', availableToTasks: phone.tools }),
      connectors: phone.connectors,
      sources: [phone.source],
      phone,
    }),
  },
  {
    needs: ['inputs', 'context'],
    buildDependencies: (get) => [
      get('inputs').options.phone,
      get('context').apiContext,
      get('inputs').options.log,
    ],
  },
);
