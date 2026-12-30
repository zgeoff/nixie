import { EVENTS_OWNER } from '@heynixie/events';
import { buildOwner } from '@heynixie/storage';
import type { ReadTransaction } from '@heynixie/storage';

const QUESTIONS = buildOwner<{
  readonly kernel_questions: {
    readonly reason: 'ruling' | 'unknown-send';
    readonly state: string;
  };
}>('kernel', []);

const SCRIPTS = buildOwner<{
  readonly scripts_scripts: { readonly state: string };
}>('scripts', []);

type ThreadUpgradeReadiness =
  | { readonly kind: 'ready' }
  | {
      readonly kind: 'refused';
      readonly reason: 'unreadable-work';
      readonly detail: string;
    }
  | {
      readonly kind: 'refused';
      readonly reason: 'unsettled-work';
      readonly pendingApprovals: number;
      readonly runningScripts: number;
      readonly detail: string;
    };

export async function readThreadUpgradeReadiness(
  tx: ReadTransaction,
): Promise<ThreadUpgradeReadiness> {
  const stale = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_projections')
    .select('name')
    .where('stale', '=', 1)
    .where((query) =>
      query.or([
        query.and([query('owner', '=', 'kernel'), query('name', '=', 'kernel-questions')]),
        query.and([query('owner', '=', 'scripts'), query('name', '=', 'scripts')]),
      ]),
    )
    .executeTakeFirst();

  if (stale !== undefined) {
    return {
      kind: 'refused',
      reason: 'unreadable-work',
      detail:
        'Start the previous version of nixie to repair its records, then check pending approvals and running scripts before upgrading.',
    };
  }

  const approvals = await QUESTIONS.toTables(tx)
    .selectFrom('kernel_questions')
    .select((query) => query.fn.countAll<number>().as('count'))
    .where('state', '=', 'open')
    .where('reason', '=', 'ruling')
    .executeTakeFirstOrThrow();

  const scriptTables = SCRIPTS.toTables(tx);

  const tables = await scriptTables.introspection.getTables();

  const scripts = tables.some((table) => table.name === 'scripts_scripts')
    ? await scriptTables
        .selectFrom('scripts_scripts')
        .select((query) => query.fn.countAll<number>().as('count'))
        .where('state', '=', 'open')
        .executeTakeFirstOrThrow()
    : { count: 0 };

  if (approvals.count === 0 && scripts.count === 0) {
    return { kind: 'ready' };
  }

  return {
    kind: 'refused',
    reason: 'unsettled-work',
    pendingApprovals: approvals.count,
    runningScripts: scripts.count,
    detail:
      'Before upgrading, use the previous version of nixie to settle pending approvals and finish or stop running scripts.',
  };
}
