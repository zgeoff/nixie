import { buildRingPush } from '../channels/build-ring-push';
import type { ServerPartValues } from '../part/server-part-values';
import type { PartDeclaration } from '../types';

export const ringDelivery: PartDeclaration<ServerPartValues, 'ring_delivery'> = {
  name: 'ring_delivery',
  feature: 'voice',
  needs: ['inputs', 'push_send'],
  start: (reader) => {
    const push = reader.get('inputs').options.config.channels?.push;
    const send = reader.get('push_send');

    const delivery =
      push === undefined || send === null ? null : buildRingPush(send, push.client_url);

    return Promise.resolve(delivery);
  },
};
