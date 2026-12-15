import { phoneSendClaimsProjection, phoneTextSource, phoneTextsProjection } from '@heynixie/phone';
import { toolActions } from '../action/tool-actions';
import { defineFeature } from '../feature/define-feature';
import { textSource } from '../triggers/text-source';
import type { PhonePart } from './start-phone-part';
import { startPhonePart } from './start-phone-part';

export const phoneFeature = defineFeature({
  id: 'phone',
  history: { projections: [phoneTextsProjection, phoneSendClaimsProjection] },
  provide: () => [textSource.provide(phoneTextSource)],
  needs: ['inputs', 'context'],
  start: (parts) => {
    const options = parts.get('inputs').options;

    return Promise.resolve(
      startPhonePart(options.phone, parts.get('context').apiContext, options.log),
    );
  },
  offers: [
    toolActions.communications.from<PhonePart>((phone) => ({
      tools: phone.tools,
      connectors: phone.connectors,
    })),
  ],
});
