import { buildProposalCoreDeps } from '@heynixie/api';
import type { NoticeRecord, NoticeSend } from '@heynixie/channels';
import { startNotifier } from '@heynixie/channels';
import { readRecords, subscribeToRecords } from '@heynixie/log/records';
import type { ServerParts } from '../types';
import type { PushSection } from './channels-section-schema';
import { probeCallLive } from './probe-call-live';
import { readNoticeApprovalCount } from './read-notice-approval-count';
import { readNoticeState } from './read-notice-state';
import { readQuietEndMs } from './read-quiet-end-ms';

export interface PushNoticesOptions {
  readonly parts: ServerParts;
  readonly push: PushSection;

  // what sends a notice to the stored subscriptions
  readonly send: NoticeSend;

  // how many pending vault entries went past their notice time; absent with no vault
  readonly readUnsettledCount: (() => Promise<number>) | null;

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

  const readUnsettled = options.readUnsettledCount;

  const notifier = startNotifier({
    clock: context.clock,
    log: parts.log,
    clientURL: options.push.client_url,
    presenceMs: options.push.presence_seconds * 1000,
    batchMs: options.push.batch_seconds * 1000,
    sender: options.send.sender,
    subscriptions: options.send.subscriptions,
    followRecords: (signal) => followNoticeRecords(parts, newest?.record.sequence ?? 0, signal),
    readState: () =>
      readNoticeState({
        log: context.log,
        readApprovalCount: () =>
          readNoticeApprovalCount(context, deps, options.proposalParts.readMemory),
        readUnsettledCount: readUnsettled,
        isSpendOn: parts.spendContext !== null,
      }),
    isPresent: (withinMs) => context.clients.presence.isPresent(withinMs),
    probeCallLive: () => probeCallLive(context.log.writer.db),
    readQuietEndMs: (nowMs) =>
      readQuietEndMs(
        { quietHours: parts.config.quiet_hours, readZone: () => context.readZone('owner') },
        nowMs,
      ),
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
