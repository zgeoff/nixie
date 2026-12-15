import type { RingPush } from '@heynixie/calls';
import type { NoticeSend } from '@heynixie/channels';
import { readPushSubscriptions, sendRingNotice } from '@heynixie/channels';

export function buildRingPush(send: NoticeSend, clientURL: string): RingPush {
  return {
    countDevices: async (tx) => {
      const subscriptions = await readPushSubscriptions(tx);

      return subscriptions.length;
    },
    send: (sent) =>
      sendRingNotice(send, {
        link: new URL(`/call?ring=${sent.callID}`, clientURL).href,
        readSendCheck: sent.readSendCheck,
      }),
  };
}
