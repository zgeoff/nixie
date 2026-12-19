import { useKey } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { attachKey } from '../attach-key.ts';
import type { Attachable } from '../attach-key.ts';
import { THREADS_SERVICE } from '../constants.ts';
import { createAttachment } from '../create-attachment.ts';
import { offersKey } from './offers-key.ts';
import type { Offering } from './offers-key.ts';
import type { AnyTrigger, Triggers, TriggersOptions } from './types.ts';

// What can happen in a feature, for any other to wait for. List the result in the feature's uses.
export function triggers<S extends Scope>(
  options: TriggersOptions<S, Readonly<Record<string, AnyTrigger>>>,
): Triggers & ServiceUse<typeof THREADS_SERVICE, S> & Attachable & Offering<S> {
  const attachment = createAttachment<UseBinding<S>>();

  return {
    service: THREADS_SERVICE,
    fire: (wired, name, firing) => {
      const feature = attachment.readBinding().feature;
      const on = name in options.offers ? `${feature}.${name}` : name;

      return attachment.readPorts().triggers.fire(wired, on, firing);
    },
    readWaits: (wired) =>
      attachment.readPorts().triggers.readWaits(wired, attachment.readBinding().feature),
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [offersKey]: { options, readBinding: attachment.readBinding },
  };
}
