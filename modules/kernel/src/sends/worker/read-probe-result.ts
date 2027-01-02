import { nameLog } from '@heynixie/logger';
import { toTagged } from '@zgeoff/std';
import { buildActionOrigin } from '../../act/build-action-origin.ts';
import { withWriteSkippingWait } from '../../act/with-write-skipping-wait.ts';
import { readHoldFacts } from '../../holds/read-holds.ts';
import { readSendHolds } from '../../holds/read-send-holds.ts';
import { buildFeatureNetwork } from '../../network/build-feature-network.ts';
import { createNetworkPass } from '../../network/create-network-pass.ts';
import { toSiteHost } from '../../places/to-site-host.ts';
import type { ActionID, ContactPlace, ProbeContext, ProbeResult, SendID } from '../../types.ts';
import { buildSendKey } from '../build-send-key.ts';
import { readCanContact } from '../steps/read-can-contact.ts';
import { readKeptPlaces } from '../steps/read-kept-places.ts';
import { readSendApproval } from '../steps/read-send-approval.ts';
import { readSendIntent } from '../steps/read-send-intent.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { runSendProbe } from './run-send-probe.ts';
import { runWithinLimit } from './run-within-limit.ts';

// What the send's probe finds. Null for a send with no probe. One whose operation or intent is gone
// can't be probed, and stays unknown. Held for one that something holds since it fell due. A forget
// of the action cuts the probe off, and noteBroken hears what a probe threw before any cut.
export async function readProbeResult(
  deps: SendsDeps,
  due: SendRow,
  signal: AbortSignal,
  noteBroken: (error: unknown) => void,
): Promise<ProbeResult<unknown> | 'held' | null> {
  const cut = new AbortController();

  // Before the first read, so a forget that comes at any time from here on cuts it off.
  deps.probes.set(due.send_id, cut);

  try {
    return await runProbe(deps, due, { signal, cut: cut.signal }, noteBroken);
  } finally {
    deps.probes.delete(due.send_id);
  }
}

interface ProbeSignals {
  // Aborts when nixie itself cuts its work off.
  readonly signal: AbortSignal;
  readonly cut: AbortSignal;
}

async function runProbe(
  deps: SendsDeps,
  due: SendRow,
  signals: ProbeSignals,
  noteBroken: (error: unknown) => void,
): Promise<ProbeResult<unknown> | 'held' | null> {
  const installed = deps.context.operations.get(due.operation);
  const send = installed?.operation.send;

  if (installed === undefined || send === undefined) {
    return { kind: 'unknown' };
  }

  // Work that goes on was probed before, so only its operation can have lost its probe since.
  if (send.probe === undefined) {
    return due.state === 'unknown' ? null : { kind: 'unknown' };
  }

  const actionID = toTagged<ActionID>(due.action_id);

  const read = await deps.context.read(async (ktx) => {
    const facts = await readHoldFacts(ktx);

    return {
      canContact: await readCanContact(ktx, deps.context, actionID),
      intent: await readSendIntent(ktx.tx, deps.context.log, due, send),
      action: await deps.parts().actions.readAction(ktx, actionID),
      holds: await readSendHolds(ktx, deps.context, facts, {
        row: due,
        runsWhileHeld: send.runsWhileHeld === true,
      }),
      kept: await readKeptPlaces(ktx, deps, due),
    };
  });

  if (read.holds.length > 0) {
    return 'held';
  }

  if (!read.canContact) {
    return null;
  }

  if (read.intent.kind !== 'present' || read.action === null) {
    return { kind: 'unknown' };
  }

  const intent = read.intent.value;
  const action = buildActionOrigin(deps.context.operations, read.action);

  const places = await writeAllowedPlaces(deps, due, read.kept);

  return runWithinLimit<ProbeResult<unknown>>(
    deps,
    {
      feature: installed.feature,
      limitMs: send.timeLimitMs,
      signal: signals.signal,
      cut: signals.cut,
      late: { kind: 'unknown' },
    },
    (access) => {
      const pass = createNetworkPass(places, access.signal, access.noteHeard);
      const work = buildFeatureNetwork(deps.context.network, pass);

      const context: ProbeContext = {
        action,
        key: buildSendKey(due),
        attempt: due.attempts,
        times: {
          queuedAtMs: due.queued_at_ms,
          approvedAtMs: due.answered_at_ms,
          startedAtMs: due.last_attempt_at_ms,
        },
        isRestored: due.is_restored === 1,
        signal: access.signal,
        log: nameLog(deps.context.writeLine, installed.feature),
        network: work.network,
        read: access.read,
      };

      return runSendProbe(send, intent, context, noteBroken);
    },
  );
}

// The places the rules still let the probe look at. The user approved the action or a rule did, so
// only a deny stops one now, and each deny is recorded.
function writeAllowedPlaces(
  deps: SendsDeps,
  due: SendRow,
  kept: readonly ContactPlace[],
): Promise<readonly ContactPlace[]> {
  if (kept.length === 0) {
    return Promise.resolve([]);
  }

  return withWriteSkippingWait(deps, async (ktx, marks) => {
    const approval = await readSendApproval(ktx, deps, due);

    const allowed: ContactPlace[] = [];

    for (const place of kept) {
      const checked = await deps.parts().actions.checkPolicy(ktx, {
        actionID: toTagged<ActionID>(due.action_id),
        marks,
        found: {
          destination: { kind: 'host', id: toSiteHost(place.origin) },
          contacts: [place],
        },
        check: {
          kind: 'attempt',
          sendID: toTagged<SendID>(due.send_id),
          attempt: due.attempts,
          answeredSeq: approval.answeredSeq,
        },
        isLook: true,
      });

      if (checked.kind === 'ruled' && checked.ruling.kind !== 'deny') {
        allowed.push(place);
      }
    }

    return allowed;
  });
}
