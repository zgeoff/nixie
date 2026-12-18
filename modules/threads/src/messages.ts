import { useKey } from '@heynixie/kernel';
import { z } from 'zod';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { THREADS_SERVICE } from './constants.ts';
import { createAttachment } from './create-attachment.ts';
import { text } from './messages/own-types.ts';
import type { MessageTypes, Threads } from './types.ts';

// It only needs to know which feature delivers, so it fits a feature of any scope.
interface Deliverer {
  readonly feature: string;
}

interface MessagesUse extends Attachable {
  readonly service: typeof THREADS_SERVICE;
  readonly [useKey]: { readonly bind: (binding: Deliverer) => () => void };
}

// A feature's way to reach any thread. List the result in the feature's uses. Each type is stored
// under the feature's name, such as reminders.due.
export function messages<const Types extends MessageTypes>(
  types: Types,
): Threads<Types> & MessagesUse {
  const attachment = createAttachment<Deliverer>();

  return {
    service: THREADS_SERVICE,
    deliver: (wired, threadID, name, delivery) => {
      const feature = attachment.readBinding().feature;
      const type = name === 'text' ? text : types[name];

      if (type === undefined) {
        throw new Error(`${feature} declares no message type ${name}`);
      }

      return attachment.readPorts().deliver(wired, {
        threadID,
        sender: feature,
        type: name === 'text' ? 'threads.text' : `${feature}.${name}`,
        delivery: { ...delivery, value: z.json().parse(type.value.parse(delivery.value)) },
      });
    },
    readThread: (wired, threadID) => attachment.readPorts().readThread(wired, threadID),
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types },
  };
}
