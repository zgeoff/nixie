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
  start: async (parts) => {
    const inputs = parts.get('inputs');
    const options = inputs.options;
    const phone = startPhonePart(options.phone, parts.get('context').apiContext, options.log);

    await inputs.work.defer(() => phone.forgetter.stop());

    return phone;
  },
  publish: [
    toolActions.communications.fromRuntime<PhonePart>((phone) => ({
      tools: phone.tools,
      connectors: phone.connectors,
    })),
  ],
});
