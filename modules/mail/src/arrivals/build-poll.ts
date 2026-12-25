import { PlaceRefusedError } from '@heynixie/kernel';
import type { Worker, WorkerContext } from '@heynixie/kernel';
import type { OfferedTriggers } from '@heynixie/threads';
import { isRecord, toSettledResult } from '@zgeoff/std';
import { MAILBOX_KINDS, MAILBOX_SUBJECT_TYPE } from '../constants.ts';
import { readMailbox } from '../state/read-mailbox.ts';
import type { ConnectedMailbox, MailOptions, MailScope, MailTokens } from '../types.ts';
import { buildPollRetry } from './build-poll-retry.ts';
import type { PollRetry } from './build-poll-retry.ts';
import type { MAIL_OFFERS } from './mail-offers.ts';
import { toKeptOrigin } from './to-kept-origin.ts';
import { writeArrivals } from './write-arrivals.ts';
import type { StageFile } from './write-arrivals.ts';

// How the poll does, for the log.
type PollHealth = 'running' | 'unhealthy' | 'stopped';

// After this many failures in a row, the log calls the poll unhealthy.
const UNHEALTHY_FAILURES = 3;

export interface PollDeps {
  readonly tokens: Pick<MailTokens, 'seal'>;
  readonly fire: OfferedTriggers<typeof MAIL_OFFERS>['fire'];
  readonly files: StageFile;
}

// Reads the mail that came to the connected mailbox. New mail, what it wakes and the poll's place go in
// one commit, so a crash leaves all of it for the next poll.
export function buildPoll(options: MailOptions, deps: PollDeps): Worker<MailScope> {
  const host = options.host;

  // In memory, so a restart asks at once. A mailbox that you connect since starts the wait again.
  const state: { retry: PollRetry | null; health: PollHealth | null } = {
    retry: null,
    health: null,
  };

  const logHealth = (context: Pick<WorkerContext<MailScope>, 'log'>, health: PollHealth) => {
    if (state.health !== health) {
      state.health = health;

      context.log('trigger_source.health', { source: 'mail', health });
    }
  };

  // Returns whether more waits.
  const pollOnce = async (
    context: WorkerContext<MailScope>,
    mailbox: ConnectedMailbox,
  ): Promise<boolean> => {
    const out = {
      network: context.network,
      signal: context.signal,
      secret: deps.tokens.seal(mailbox.secretRef),
      address: mailbox.address,
    };

    // Mail from before the mailbox was connected is never read.
    const changes =
      mailbox.cursor === null
        ? { cursor: await host.begin(out), mails: [], hasMore: true }
        : await host.readChanges(out, mailbox.cursor);

    await writeArrivals(context, changes, { mailbox, options, ...deps });

    return changes.hasMore;
  };

  return {
    name: 'poll',
    everyMs: options.settings.hostPollIntervalMs,
    runsWhileHeld: 'only-a-pause',
    wakesOn: { kinds: [MAILBOX_KINDS.connected] },
    reaches: async (tx) => {
      const mailbox = await readMailbox(tx);

      return mailbox === null
        ? []
        : [...host.origins, ...mailbox.foundOrigins].map((origin) => ({
            origin,
            coveredBy: mailbox.connectedBy,
          }));
    },
    work: async (context) => {
      const mailbox = await context.read((tx) => readMailbox(tx));

      if (mailbox === null) {
        state.retry = null;

        // Without this line, the log would still end on a mailbox that is read.
        if (state.health !== null) {
          logHealth(context, 'stopped');
        }

        return { nextAtMs: null };
      }

      const earlier = state.retry?.connectedBy === mailbox.connectedBy ? state.retry : null;

      if (earlier !== null && earlier.retryAtMs > context.atMs) {
        return { nextAtMs: earlier.retryAtMs, isStillFailing: true };
      }

      const polled = await toSettledResult(pollOnce(context, mailbox));

      if (polled.status === 'fulfilled') {
        state.retry = null;

        logHealth(context, 'running');

        return { nextAtMs: polled.value ? context.atMs : null };
      }

      const origin = pickNewOrigin(polled.reason, mailbox, host.hostSuffixes);

      // The next round names the place, and the rules judge it then.
      if (origin !== null) {
        await context.write((tx) =>
          tx.append({
            kind: MAILBOX_KINDS.originFound,
            subject: { type: MAILBOX_SUBJECT_TYPE, id: mailbox.mailboxID },
            clear: { origin },
          }),
        );

        return { nextAtMs: context.atMs, isStillFailing: earlier !== null };
      }

      state.retry = buildPollRetry(earlier, {
        connectedBy: mailbox.connectedBy,
        nowMs: context.atMs,
        askedMs: pickAskedMs(polled.reason),
      });

      // A successful poll writes no line, so whoever checks the mailbox looks for these.
      context.log(
        'mail.host_read_failed',
        {
          failures: state.retry.failures,
          retryInMs: state.retry.retryAtMs - context.atMs,
          reason: polled.reason instanceof Error ? polled.reason.message : 'the read failed',
        },
        'error',
      );

      if (state.retry.failures >= UNHEALTHY_FAILURES) {
        logHealth(context, 'unhealthy');
      }

      return { nextAtMs: state.retry.retryAtMs, failures: [polled.reason] };
    },
  };
}

// The regional host that the service named and that no round has named yet, or null.
function pickNewOrigin(
  failure: unknown,
  mailbox: Pick<ConnectedMailbox, 'foundOrigins'>,
  hostSuffixes: readonly string[],
): string | null {
  const origin =
    failure instanceof PlaceRefusedError ? toKeptOrigin(failure.place, hostSuffixes) : null;

  return origin === null || mailbox.foundOrigins.includes(origin) ? null : origin;
}

// How long the service asked to be left alone, which any failure of a host can carry, or 0.
function pickAskedMs(failure: unknown): number {
  const askedMs = isRecord(failure) ? failure['retryAfterMs'] : null;

  return typeof askedMs === 'number' ? askedMs : 0;
}
