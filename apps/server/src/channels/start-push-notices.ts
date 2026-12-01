import { buildProposalCoreDeps, readApprovalItems } from '@heynixie/api';
import type { NoticeRecord } from '@heynixie/channels';
import { createPushSubscriptions, startNotifier } from '@heynixie/channels';
import {
  makeAddressCheck,
  resolveHostAddresses,
  startCheckingProxy,
} from '@heynixie/egress/address';
import { readRecords, subscribeToRecords } from '@heynixie/log/records';
import { pickReturnAt } from '@heynixie/proposals';
import { buildWebPushSender } from '@heynixie/push-webpush';
import { resolveTestHostAddresses } from '../server/resolve-test-host-addresses';
import type { ServerParts } from '../types';
import type { PushSection } from './channels-section-schema';
import { isProxyBypassed } from './is-proxy-bypassed';
import { readNoticeState } from './read-notice-state';

export interface PushNoticesOptions {
  readonly parts: ServerParts;
  readonly push: PushSection;

  // the VAPID private key, which the secrets file holds
  readonly vapidPrivateKey: string;

  // the memory and prompts that the digest's items read, as the API's own approval calls get them
  readonly proposalParts: Parameters<typeof buildProposalCoreDeps>[1];
}

// Starts the notifier, which follows the log from its newest record and sends a web push notice to
// every stored subscription when the items that wait for the user change.
export async function startPushNotices(options: PushNoticesOptions): Promise<void> {
  const parts = options.parts;
  const context = parts.apiContext;
  const deps = buildProposalCoreDeps(context, options.proposalParts);

  const [newest] = await readRecords(context.log, {
    afterSequence: 0,
    order: 'newest',
    limit: 1,
  });

  const resolveHost = NIXIE_TEST_BUILD ? resolveTestHostAddresses : resolveHostAddresses;

  const proxy = await startCheckingProxy({
    checkAddress: makeAddressCheck([]),
    resolveHost,
    scanURL: () => Promise.resolve(),
    scanText: () => Promise.resolve(),
    canTunnel: true,
  });

  await parts.cleanup.defer(() => proxy.stop());

  const proxyURL = `http://127.0.0.1:${String(proxy.port)}`;
  const noProxy = [process.env['NO_PROXY'], process.env['no_proxy']].filter(Boolean).join(',');

  const notifier = startNotifier({
    clock: context.clock,
    log: parts.log,
    clientURL: options.push.client_url,
    presenceMs: options.push.presence_seconds * 1000,
    batchMs: options.push.batch_seconds * 1000,
    sender: buildWebPushSender({
      vapid: {
        subject: options.push.client_url,
        publicKey: options.push.vapid_public_key,
        privateKey: options.vapidPrivateKey,
      },

      // a subscription's endpoint is the browser's word, so each post leaves through the proxy,
      // which resolves the host once and connects to an address it checked as public
      fetch: (url, init) =>
        isProxyBypassed(url, noProxy)
          ? Promise.reject(new Error('NO_PROXY exempts the endpoint from the checking proxy'))
          : globalThis.fetch(url, { ...init, proxy: proxyURL }),
    }),
    subscriptions: createPushSubscriptions(context.log.writer),
    followRecords: (signal) => followNoticeRecords(parts, newest?.record.sequence ?? 0, signal),
    readState: () =>
      readNoticeState({
        log: context.log,
        readApprovalCount: async () => {
          const listed = await readApprovalItems(context, deps, options.proposalParts.readMemory);

          return listed.items.length + listed.unknownOutcomes.length;
        },
        isSpendOn: parts.spendContext !== null,
      }),
    isPresent: (withinMs) => context.clients.presence.isPresent(withinMs),
    readQuietEndMs: async (nowMs) => {
      const quietHours = parts.config.quiet_hours;

      if (quietHours === undefined) {
        return null;
      }

      const zone = await context.readZone('owner');

      const endMs = pickReturnAt(nowMs, quietHours, zone);

      return endMs > nowMs ? endMs : null;
    },
  });

  await parts.cleanup.defer(() => notifier.stop());
}

async function* followNoticeRecords(
  parts: ServerParts,
  afterSequence: number,
  signal: AbortSignal,
): AsyncGenerator<NoticeRecord> {
  const records = subscribeToRecords(parts.apiContext.log, { afterSequence, signal });

  for await (const entry of records) {
    yield { kind: entry.record.kind, payload: entry.record.payload };
  }
}
