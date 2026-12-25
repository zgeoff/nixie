import { serviceUseMark } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { attachKey } from '../service/attach-key.ts';
import type { Attachable } from '../service/attach-key.ts';
import { createAttachment } from '../service/create-attachment.ts';
import type { OfferOptions, OfferedTriggers, TriggerMap } from '../types.ts';
import { offerKey } from './offer-key.ts';
import type { Offering } from './offer-key.ts';

// What can happen in a feature, for any other feature to wait for. List the result in the
// feature's uses, beside the threads.messages.use() that declares each trigger's message type.
export function createTriggerOffer<S extends Scope, const Offers extends TriggerMap>(
  options: OfferOptions<S, Offers>,
): OfferedTriggers<Offers> & ServiceUse<typeof THREADS_SERVICE, S> & Attachable & Offering<S> {
  const attachment = createAttachment<UseBinding<S>>();

  return {
    service: THREADS_SERVICE,
    fire: (wired, name, firing) =>
      attachment.getPorts().fire(wired, { feature: attachment.getBinding().feature, name, firing }),
    setWaitForAsker: (wired, action, wait) =>
      attachment.getPorts().setAskerWait(wired, attachment.getBinding().feature, action, wait),
    limitWaitForAsker: (wired, key, untilMs) =>
      attachment.getPorts().endAskerWait(wired, attachment.getBinding().feature, key, untilMs),
    stopWaitForAsker: (wired, key) =>
      attachment.getPorts().stopAskerWait(wired, attachment.getBinding().feature, key),
    mayStop: (wired, waitID, by) =>
      attachment
        .getPorts()
        .readMayStop(wired, { feature: attachment.getBinding().feature, waitID, by }),
    [serviceUseMark]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [offerKey]: { options, getBinding: attachment.getBinding },
  };
}
