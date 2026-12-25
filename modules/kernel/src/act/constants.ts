import { systemActor } from '../authoring/system-actor.ts';

export const ACTION_STARTED = 'kernel.action-started';
export const ACTION_RULED = 'kernel.action-ruled';
export const ACTION_SETTLED = 'kernel.action-settled';
export const ACTION_EDITED = 'kernel.action-edited';
export const ACTION_DESCRIBED = 'kernel.action-described';
export const CAUSE_STOPPED = 'kernel.cause-stopped';

// The user opened the private words of an action.
export const PRIVATE_OPENED = 'kernel.private-opened';

// The loop that erases old results, and the actor it erases them as, so a read can tell a result
// that expired from one a forget erased.
export const RESULT_EXPIRY_LOOP = 'kernel.result-expiry';
export const RESULT_EXPIRY_ACTOR = systemActor(RESULT_EXPIRY_LOOP);

// What the assistant reads of an action that a stop cut off while its prepare ran.
export const CUT_OFF_REASON =
  "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.";

// What the assistant reads of an action that a forget came during.
export const FORGOTTEN_REASON = 'A forget came during this action, so nixie kept nothing from it.';

// What activity reads in place of a ruling's reason that a forget erased.
export const FORGOTTEN_RULING_TEXT = 'The reason for this ruling was forgotten.';

// What anyone but the reader who asks for private words reads in place of why an action failed.
export const PRIVATE_REASON = 'The reason is private.';

// What the record of an action reads when its caller gave up on it while it ran.
export const CALLED_OFF_REASON =
  'this was called off while it ran, so part of it may have happened';

// The repeat of a key asked inside the action it repeats, which would wait on itself for good.
export const SELF_WAIT_REASON =
  'this action repeats a key that is still running in the same call, and an action cannot wait on itself';
