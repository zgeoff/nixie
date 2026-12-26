import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { ACCOUNT_KINDS, RUN_TOLD_KIND } from '../constants.ts';
import type { GoogleTables } from '../types.ts';
import { parseAccountEvent } from './parse-account-event.ts';

type AccountChange = Partial<GoogleTables['google_accounts']>;

const WORKING = { state: 'working', why: null, broken_since_ms: null, failed_calls: 0 } as const;

// Every account, and the task runs that heard about it. A forgotten account keeps its sign-in's ref, so
// the page can say what Google answered.
export const accountsProjection: Projection<GoogleTables> = {
  name: 'accounts',
  version: 2,
  kinds: [...Object.values(ACCOUNT_KINDS), RUN_TOLD_KIND],
  reset: async (db) => {
    await db.deleteFrom('google_accounts').execute();
    await db.deleteFrom('google_told_runs').execute();
  },
  apply: async (db, event) => {
    const accountID = event.subject.id;

    const update = async (values: AccountChange): Promise<void> => {
      await db
        .updateTable('google_accounts')
        .set(values)
        .where('account_id', '=', accountID)
        .execute();
    };

    await match(parseAccountEvent(event))
      .with({ is: 'signed-in' }, (signedIn) => writeSignedIn(db, event, signedIn, event.eventID))
      .with({ is: 'changed', now: 'off' }, () => update({ is_off: 1 }))
      .with({ is: 'changed', now: 'on' }, () => update({ is_off: 0 }))
      .with({ is: 'changed', now: 'working' }, () => update(WORKING))
      .with({ is: 'changed' }, async (broken) => {
        // A break that goes from failing to ended is one break, counted from its start.
        await db
          .updateTable('google_accounts')
          .set((eb) => ({
            state: broken.now === 'ended' ? 'ended' : 'failing',
            why: broken.why,
            broken_since_ms: eb.fn.coalesce('broken_since_ms', eb.val(event.atMs)),
            last_worked_at_ms: broken.lastWorkedAtMs,
          }))
          .where('account_id', '=', accountID)
          .execute();
      })
      .with({ is: 'checked' }, (checked) =>
        update({
          checked: JSON.stringify(checked.permissions),
          checked_at_ms: event.atMs,
          last_worked_at_ms: event.atMs,
        }),
      )
      .with({ is: 'call-failed' }, async () => {
        await db
          .updateTable('google_accounts')
          .set((eb) => ({ failed_calls: eb('failed_calls', '+', 1) }))
          .where('account_id', '=', accountID)
          .execute();
      })
      .with({ is: 'run-told' }, async (told) => {
        await db
          .insertInto('google_told_runs')
          .values({
            run_id: told.runID,
            account_id: accountID,
            is_broken: told.isBroken ? 1 : 0,
            at_ms: event.atMs,
          })
          .execute();
      })
      .exhaustive();
  },
  forget: async (db, event) => {
    const parsed = parseAccountEvent(event);

    if (parsed.is === 'signed-in') {
      await writeSignedIn(db, event, parsed, null);

      await db.deleteFrom('google_told_runs').where('account_id', '=', event.subject.id).execute();
    }
  },
};

type ProjectionDB = Parameters<Projection<GoogleTables>['forget']>[0];

type SignedInEvent = Extract<ReturnType<typeof parseAccountEvent>, { is: 'signed-in' }>;

// eventID is null for an erased event, which leaves nothing of the account but how to find its sign-in.
async function writeSignedIn(
  db: ProjectionDB,
  event: EventEnvelope,
  signedIn: SignedInEvent,
  eventID: string | null,
): Promise<void> {
  const latest = {
    ...WORKING,
    event_id: eventID,
    sign_in_ref: signedIn.signInRef,
    identity_digest: signedIn.identityDigest,
    action_id: signedIn.actionID,
    scopes: JSON.stringify(signedIn.scopes),
    ends_at_ms: signedIn.endsAtMs,
    signed_in_seq: event.seq,
    checked: null,
    checked_at_ms: null,
  };

  const fresh = { is_off: 0, last_worked_at_ms: null } as const;
  const changed = eventID === null ? { ...latest, ...fresh } : latest;

  await db
    .insertInto('google_accounts')
    .values({
      ...latest,
      ...fresh,
      account_id: event.subject.id,
      since_seq: event.seq,
      connected_at_ms: event.atMs,
    })
    .onConflict((conflict) => conflict.column('account_id').doUpdateSet(changed))
    .execute();
}
