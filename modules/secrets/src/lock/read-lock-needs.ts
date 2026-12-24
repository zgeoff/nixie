import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import { findLockPart } from './find-lock-part.ts';
import { readLockSalt } from './read-lock-salt.ts';
import { readLockView } from './read-lock-view.ts';
import type { AskedAct, KeyFor, LockNeeds, LockOptions } from './types.ts';

const CHANGES_LOCK: ReadonlySet<string> = new Set([
  'secrets.set-up-lock',
  'secrets.add-lock-copy',
  'secrets.replace-recovery-copy',
]);

// What a page needs of the lock for one act, or null for an act that opens nothing. For an approval
// these are the needs of the action behind the card. An action whose secrets are under two locks
// needs nothing here, and is refused when it opens them.
export async function readLockNeeds(
  tx: ReadTx<ServiceScope>,
  options: LockOptions | null,
  asked: AskedAct,
): Promise<LockNeeds | null> {
  if (options === null) {
    return null;
  }

  const target = await readTarget(tx, options, asked);

  if (target === null) {
    return null;
  }

  const view = await readLockView(tx);

  const salt = view?.salt ?? readLockSalt(tx);
  const copies = view?.copies ?? [];

  if (CHANGES_LOCK.has(target.act.operation)) {
    return { salt, copies, opens: null, for: target.for };
  }

  const refs = await readRefs(tx, options, target.act);

  if (refs.length === 0) {
    return null;
  }

  const locks = await tx.db
    .selectFrom('secrets_secret_current')
    .innerJoin('secrets_locks', 'secrets_locks.lock_id', 'secrets_secret_current.lock_id')
    .select(['secrets_locks.lock_id', 'secrets_locks.event_id'])
    .distinct()
    .where('ref', 'in', [...refs])
    .execute();

  const [lock] = locks;

  if (lock === undefined || locks.length > 1) {
    return null;
  }

  const payload = await tx.readPayload(lock.event_id);

  const sealedKey = findLockPart(payload, 'sealedKey');

  return sealedKey === null
    ? null
    : { salt, copies, opens: { lockID: lock.lock_id, sealedKey }, for: target.for };
}

type ApprovedQuestion = Parameters<LockOptions['readAskedAction']>[1];

const approval = z.object({
  questionID: z.custom<ApprovedQuestion>(isText),
  choice: z.literal('approve'),
});

interface Target {
  readonly act: AskedAct;
  readonly for: KeyFor;
}

async function readTarget(
  tx: ReadTx<ServiceScope>,
  options: LockOptions,
  asked: AskedAct,
): Promise<Target | null> {
  if (asked.operation !== 'kernel.answer') {
    return { act: asked, for: 'this-call' };
  }

  const answer = approval.safeParse(asked.input);

  if (!answer.success) {
    return null;
  }

  const action = await options.readAskedAction(tx.wired, answer.data.questionID);

  return action === null ? null : { act: action, for: { actionID: action.actionID } };
}

function isText(value: unknown): boolean {
  return typeof value === 'string' && value !== '';
}

const revealed = z.object({ ref: z.string() });

function readRefs(
  tx: ReadTx<ServiceScope>,
  options: LockOptions,
  act: AskedAct,
): Promise<readonly string[]> {
  if (act.operation === 'secrets.reveal') {
    const input = revealed.safeParse(act.input);
    const refs = input.success ? [input.data.ref] : [];

    return Promise.resolve(refs);
  }

  const opens = options.opens ?? {};
  const read = Object.hasOwn(opens, act.operation) ? opens[act.operation] : undefined;

  return read === undefined ? Promise.resolve([]) : read(tx.wired, act.input);
}
