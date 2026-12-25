import { serviceUseMark } from '@heynixie/kernel';
import type { AnyScope, Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { AGENT_SERVICE } from '../../constants.ts';
import type { Asks } from '../asks/types.ts';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { createAttachment } from './create-attachment.ts';

// Lets a feature ask a model one small question, with no thread and no tools.
export function createAsksUse<S extends Scope = AnyScope>(): Asks &
  ServiceUse<typeof AGENT_SERVICE, S> &
  Attachable {
  const attachment = createAttachment<UseBinding<S>>();

  return {
    ask: (ask) => attachment.getPorts().runAsk(attachment.getBinding().feature, ask),
    service: AGENT_SERVICE,
    [serviceUseMark]: { bind: attachment.bind },

    // It opens no thread, so none is its to interrupt.
    [attachKey]: { attach: attachment.attach, interrupt: () => Promise.resolve(false) },
  };
}
