import { serviceUseMark } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { THREADS_SERVICE } from '../constants.ts';
import { attachKey } from '../service/attach-key.ts';
import type { Attachable } from '../service/attach-key.ts';
import { createAttachment } from '../service/create-attachment.ts';
import type { MessageTypes, Threads } from '../types.ts';
import { text } from './own-types.ts';
import { pickPastedSpans } from './pick-pasted-spans.ts';

// It only needs to know which feature delivers, so it fits a feature of any scope.
interface Deliverer {
  readonly feature: string;
}

interface MessagesUse extends Attachable {
  readonly service: typeof THREADS_SERVICE;
  readonly [serviceUseMark]: { readonly bind: (binding: Deliverer) => () => void };
}

// A feature's way to reach any thread. List the result in the feature's uses. Each type is stored
// under the feature's name, such as reminders.due.
export function createMessagesUse<const Types extends MessageTypes>(
  types: Types,
): Threads<Types> & MessagesUse {
  const attachment = createAttachment<Deliverer>();

  return {
    service: THREADS_SERVICE,
    deliver: (wired, threadID, name, delivery) => {
      const feature = attachment.getBinding().feature;
      const isText = name === 'text';
      const type = isText ? text : types[name];

      if (type === undefined) {
        throw new Error(`${feature} declares no message type ${name}`);
      }

      if (delivery.reference !== undefined && type.readValue === undefined) {
        throw new Error(`${feature}.${name} has no reader for a delivery reference`);
      }

      const schema: z.ZodType = type.value;
      const parsed = schema.parse(delivery.value);
      const placed = isText ? toPlacedText(parsed) : parsed;

      return attachment.getPorts().deliver(wired, {
        threadID,
        sender: feature,
        type: isText ? 'threads.text' : `${feature}.${name}`,
        delivery: { ...delivery, value: toStoredValue(placed) },
      });
    },
    readThread: (wired, threadID) => attachment.getPorts().readThread(wired, threadID),
    readDelivered: (wired, threadID, keys) =>
      attachment
        .getPorts()
        .readDelivered(wired, { sender: attachment.getBinding().feature, threadID, keys }),
    readThreadsThatMay: (wired, operations) =>
      attachment.getPorts().readThreadsThatMay(wired, operations),
    [serviceUseMark]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types },
  };
}

// Text whose spans can't be placed keeps none, so all of it reads as the user's own words.
function toPlacedText(value: unknown): unknown {
  const typed = text.value.parse(value);

  if (typed.pasted === undefined) {
    return typed;
  }

  return { ...typed, pasted: pickPastedSpans(typed.text, typed.pasted) };
}

function toStoredValue(value: unknown): JsonValue {
  return z.json().parse(value);
}
