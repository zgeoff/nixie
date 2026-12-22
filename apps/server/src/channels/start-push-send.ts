import type { NoticeSend } from '@heynixie/channels';
import { createPushSubscriptions } from '@heynixie/channels';
import {
  makeAddressCheck,
  resolveHostAddresses,
  startCheckingProxy,
} from '@heynixie/egress/address';
import type { Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import { buildWebPushSender } from '@heynixie/push-webpush';
import { resolveTestHostAddresses } from '../server/resolve-test-host-addresses';
import type { Cleanup } from '../types';
import type { PushSection } from './channels-section-schema';
import { makePushFetch } from './make-push-fetch';

export interface PushSendOptions {
  readonly push: PushSection;

  // the VAPID private key, which the secrets file holds
  readonly vapidPrivateKey: string;
  readonly log: Log;
  readonly logEvent: Logger;
  readonly cleanup: Cleanup;

  // the fetch that every notice leaves by, through the checking proxy
  readonly fetch: typeof fetch;
}

// Starts the proxy that every web push leaves through, and returns what sends a notice to the
// stored subscriptions. The notifier and a call's ring share it.
export async function startPushSend(options: PushSendOptions): Promise<NoticeSend> {
  const resolveHost = NIXIE_TEST_BUILD ? resolveTestHostAddresses : resolveHostAddresses;

  const proxy = await startCheckingProxy({
    checkAddress: makeAddressCheck([]),
    resolveHost,
    scanURL: () => Promise.resolve(),
    scanText: () => Promise.resolve(),
    canTunnel: true,
  });

  await options.cleanup.defer(() => proxy.stop());

  return {
    sender: buildWebPushSender({
      vapid: {
        subject: options.push.client_url,
        publicKey: options.push.vapid_public_key,
        privateKey: options.vapidPrivateKey,
      },
      fetch: makePushFetch(`http://127.0.0.1:${String(proxy.port)}`, options.fetch),
    }),
    subscriptions: createPushSubscriptions(options.log.writer),
    log: options.logEvent,
  };
}
