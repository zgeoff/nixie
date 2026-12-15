import { phoneSendClaimsProjection, phoneTextSource, phoneTextsProjection } from '@heynixie/phone';
import { toolActions } from '../action/tool-actions';
import { defineFeature } from '../feature/define-feature';
import { textSource } from '../triggers/text-source';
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
  contribute: (phone) => [
    toolActions.communications.provide({ tools: phone.tools, connectors: phone.connectors }),
  ],
});
