import type { JsonObject, ReadTx, WiredReadPort, WiredTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ClientSecret } from '../service/to-default-sign-in.ts';
import { buildStateDigest } from './build-state-digest.ts';
import { findSharedGrant } from './find-shared-grant.ts';
import { isAccountLeaving } from './is-account-leaving.ts';
import { SIGN_IN_KINDS } from './sign-in-kinds.ts';
import type { ServiceScope, SignInsPlan } from './sign-ins-plan.ts';
import { toPendingSignIn } from './to-pending-sign-in.ts';
import type { GrantName, PendingSignIn, SignInFailure, SignInReturn } from './types.ts';

// How long you have to come back from the provider's page.
const SIGN_IN_LASTS_MS = 10 * 60_000;

// How long an expired sign-in can still say so to a late return.
const EXPIRED_KEPT_MS = 24 * 60 * 60_000;

interface AskedSignIn {
  readonly holder: string;
  readonly sessionID: string;
  readonly state: string;
  readonly pending: PendingSignIn;
}

export interface FoundSignIn {
  readonly signIn: string;
  readonly holder: string;
  readonly expiresAtMs: number;
  readonly pending: PendingSignIn;
  readonly client: ClientSecret | null;

  // the sign-in it renews has been removed
  readonly isReplacedGone: boolean;
}

type FoundReturn =
  | { readonly kind: 'found'; readonly found: FoundSignIn }
  | { readonly kind: 'refused'; readonly reason: 'not-found' | 'other-session' | 'try-again' };

type EndOutcome = SignInFailure | 'replaced' | 'signed-in';

interface OverdueSignIn {
  readonly sign_in_id: string;
  readonly holder: string;
  readonly may_have_left: number;
}

export interface PendingSignIns {
  readonly writeAsked: (
    wired: WiredTx,
    asked: AskedSignIn,
  ) => Promise<{ readonly signIn: string; readonly expiresAtMs: number }>;
  readonly readReturn: WiredReadPort<
    [asked: Pick<SignInReturn, 'sessionID' | 'state'>],
    FoundReturn
  >;
  readonly readIsPending: WiredReadPort<[signIn: string], boolean>;
  readonly readIsLeaving: WiredReadPort<[grant: GrantName], boolean>;
  readonly readIsShared: WiredReadPort<[grant: GrantName], boolean>;
  readonly writeSent: (wired: WiredTx, signIn: string, mayHaveLeft: boolean) => Promise<boolean>;
  readonly writeEnded: (wired: WiredTx, signIn: string, outcome: EndOutcome) => Promise<boolean>;
  readonly listOverdue: WiredReadPort<[], readonly OverdueSignIn[]>;
}

// The sign-ins that wait for their return, as the store keeps them.
export function createPendingSignIns(plan: SignInsPlan): PendingSignIns {
  const kit = plan.kit;

  const writeAsked = kit.port(async (tx, asked: AskedSignIn) => {
    const older = await tx.db
      .selectFrom('secrets_pending_sign_ins')
      .select(['sign_in_id', 'event_id'])
      .where('holder', '=', asked.holder)
      .where('session_id', '=', asked.sessionID)
      .execute();

    const payloads = await tx.readPayloads(older.map((row) => row.event_id));

    for (const row of older) {
      const before = toPendingSignIn(payloads.get(row.event_id));

      if (before === null || toPurpose(before) === toPurpose(asked.pending)) {
        await writeEndedIn(tx, row.sign_in_id, 'replaced');
      }
    }

    const subject = tx.newSubject('secrets.sign-in');
    const expiresAtMs = tx.nowMs + SIGN_IN_LASTS_MS;

    const payload: JsonObject = z
      .record(z.string(), z.json())
      .parse(structuredClone(asked.pending));

    await tx.append({
      kind: SIGN_IN_KINDS.asked,
      subject,
      clear: {
        expiresAtMs,
        sessionID: asked.sessionID,
        holder: asked.holder,
        stateDigest: buildStateDigest(asked.state),
      },
      payload,

      // A forget of the action takes the sign-in with it.
      references: [
        { role: 'copies', target: { type: 'kernel.action', id: asked.pending.actionID } },
      ],
    });

    return { signIn: subject.id, expiresAtMs };
  });

  const readReturn = kit.readPort(
    async (tx, asked: Pick<SignInReturn, 'sessionID' | 'state'>): Promise<FoundReturn> => {
      const row = await tx.db
        .selectFrom('secrets_pending_sign_ins')
        .selectAll()
        .where('state_digest', '=', buildStateDigest(asked.state))
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'refused', reason: 'not-found' };
      }

      if (row.session_id !== asked.sessionID) {
        return { kind: 'refused', reason: 'other-session' };
      }

      const isOpen = await plan.browsers?.isSessionOpen(tx.wired, asked.sessionID);

      // It locked as you came back, so the same return works once you unlock.
      if (isOpen !== true) {
        return { kind: 'refused', reason: 'try-again' };
      }

      const opened = await tx.readPayload(row.event_id);

      const pending = toPendingSignIn(opened);

      if (pending === null || row.may_have_left === 1 || plan.findHooks(row.holder) === undefined) {
        return { kind: 'refused', reason: 'not-found' };
      }

      const grants = await plan.readGrants(tx.wired);

      return {
        kind: 'found',
        found: {
          signIn: row.sign_in_id,
          holder: row.holder,
          expiresAtMs: row.expires_at_ms,
          pending,
          client:
            pending.clientRef === undefined
              ? null
              : await plan.readClient(tx.wired, pending.clientRef),
          isReplacedGone:
            pending.replaces !== undefined &&
            !grants.kept.some((kept) => kept.ref === pending.replaces),
        },
      };
    },
  );

  const readIsPending = kit.readPort((tx, signIn: string) => readIsWaiting(tx, signIn));

  const readIsLeaving = kit.readPort(async (tx, grant: GrantName) => {
    const grants = await plan.readGrants(tx.wired);

    return isAccountLeaving(grants, grant);
  });

  const readIsShared = kit.readPort(async (tx, grant: GrantName) => {
    const grants = await plan.readGrants(tx.wired);

    return findSharedGrant(grants, grant, null) !== null;
  });

  // Answers false once another return, an end or a forget got there first.
  const writeSent = kit.port(async (tx, signIn: string, mayHaveLeft: boolean) => {
    const row = await tx.db
      .selectFrom('secrets_pending_sign_ins')
      .select('may_have_left')
      .where('sign_in_id', '=', signIn)
      .executeTakeFirst();

    if (row === undefined || (row.may_have_left === 1) === mayHaveLeft) {
      return false;
    }

    await tx.append({
      kind: SIGN_IN_KINDS.sent,
      subject: { type: 'secrets.sign-in', id: signIn },
      clear: { mayHaveLeft },
    });

    return true;
  });

  const writeEnded = kit.port(writeEndedIn);

  const listOverdue = kit.readPort((tx) =>
    tx.db
      .selectFrom('secrets_pending_sign_ins')
      .select(['sign_in_id', 'holder', 'may_have_left'])
      .where((eb) =>
        eb.or([eb('may_have_left', '=', 1), eb('expires_at_ms', '<=', tx.nowMs - EXPIRED_KEPT_MS)]),
      )
      .execute(),
  );

  return {
    writeAsked,
    readReturn,
    readIsPending,
    readIsLeaving,
    readIsShared,
    writeSent,
    writeEnded,
    listOverdue,
  };
}

// What two sign-ins are both for, so the later one takes the place of the other.
function toPurpose(pending: PendingSignIn): string {
  return pending.replaces ?? new URL(pending.provider.tokenURL).origin;
}

// Its words go with it, and no forget: the action that asked keeps what it says.
async function writeEndedIn(
  tx: WriteTx<ServiceScope>,
  signIn: string,
  outcome: EndOutcome,
): Promise<boolean> {
  const isPending = await readIsWaiting(tx, signIn);

  if (!isPending) {
    return false;
  }

  const subject = { type: 'secrets.sign-in', id: signIn } as const;

  await tx.append({ kind: SIGN_IN_KINDS.ended, subject, clear: { outcome } });
  await tx.dropWords(subject);

  return true;
}

async function readIsWaiting(tx: ReadTx<ServiceScope>, signIn: string): Promise<boolean> {
  const row = await tx.db
    .selectFrom('secrets_pending_sign_ins')
    .select('sign_in_id')
    .where('sign_in_id', '=', signIn)
    .executeTakeFirst();

  return row !== undefined;
}
