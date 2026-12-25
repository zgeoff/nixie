import { serviceUseMark } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { attachKey } from '../service/attach-key.ts';
import type { Attachable } from '../service/attach-key.ts';
import { createAttachment } from '../service/create-attachment.ts';
import type { WaitUseOptions, Waits } from '../types.ts';
import { waitKey } from './wait-key.ts';
import type { Waiting } from './wait-key.ts';

// A feature's waits for the triggers of any feature. List the result in the feature's uses, beside
// the runner of the threads that hear them: a wait hears by the runner's kind of thread.
export function createWaitUse<S extends Scope>(
  options: WaitUseOptions<S>,
): Waits & ServiceUse<typeof THREADS_SERVICE, S> & Attachable & Waiting<S> {
  const attachment = createAttachment<UseBinding<S>>();
  const getFeature = () => attachment.getBinding().feature;

  return {
    service: THREADS_SERVICE,
    set: (wired, wait) => attachment.getPorts().setWait(wired, getFeature(), wait),
    check: (wired, wait) => attachment.getPorts().checkWait(wired, getFeature(), wait),
    pickExpiresAtMs: (when) => attachment.getPorts().pickExpiresAtMs(when),
    stop: (wired, key) => attachment.getPorts().stopWait(wired, getFeature(), key),
    describe: (wired, when) => attachment.getPorts().describeWhen(wired, when),
    read: (wired, key) => attachment.getPorts().readWait(wired, getFeature(), key),
    [serviceUseMark]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [waitKey]: { options, getBinding: attachment.getBinding },
  };
}
