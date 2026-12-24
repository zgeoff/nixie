import { SendRefusedError } from '@heynixie/kernel';
import type { ActionID, AttemptContext, ReadTx } from '@heynixie/kernel';
import type { OpenSandbox, PersistentSandboxes } from '@heynixie/sandboxes';
import { CLEARING_SUBJECT_TYPE, DESKTOP_KEY } from '../constants.ts';
import { readOpenings } from '../state/read-openings.ts';
import { readSitesToClear } from '../state/read-sites-to-clear.ts';
import type { ComputerScope, PageChecks } from '../types.ts';
import { connectGuest } from './connect-guest.ts';
import type { GuestConnection } from './types.ts';

export interface DesktopPlan {
  readonly sandboxes: Pick<PersistentSandboxes, 'open'>;
  readonly pageChecks: PageChecks;
  readonly timeZone: () => string;
  readonly locale: string | null;

  // Names this start of nixie to the guest. Every connection of one start gives the same.
  readonly run: { id: string | null };
}

export interface Desktop extends AsyncDisposable {
  readonly guest: GuestConnection;
  readonly sandbox: OpenSandbox;
}

type OpeningContext = Pick<AttemptContext<ComputerScope>, 'network' | 'read' | 'signal' | 'write'>;

// own: with the attempt's own right to contact any site. last: with that of the last action that had it,
// for an act on one page or on the screen.
export async function openDesktop(
  plan: DesktopPlan,
  context: OpeningContext,
  by: 'last' | 'own',
): Promise<Desktop> {
  const sandbox = await (by === 'own' ? openOwn(plan, context) : openLast(plan, context));

  return connectDesktop(plan, sandbox, context);
}

async function openOwn(plan: DesktopPlan, context: OpeningContext): Promise<OpenSandbox> {
  const sandbox = await plan.sandboxes.open(DESKTOP_KEY, {
    attempt: context,
    whenMoving: 'refuse',
  });

  if (sandbox === null) {
    // It goes by itself once the move is over.
    throw new SendRefusedError('the computer is moving to a new version', { canClear: true });
  }

  return sandbox;
}

async function openLast(plan: DesktopPlan, context: OpeningContext): Promise<OpenSandbox> {
  const openings = await context.read(readOpenings);
  const sandbox = await openWithLast(plan, openings, context.signal);

  if (sandbox === 'none') {
    throw new SendRefusedError('no page is open, so open one with computer.browser-open first');
  }

  if (sandbox === null) {
    throw new SendRefusedError('the computer is moving to a new version, which closed its pages');
  }

  return sandbox;
}

// Null while the desktop moves, and none when no action may open it any more.
export async function openWithLast(
  plan: DesktopPlan,
  openings: readonly ActionID[],
  signal?: AbortSignal,
): Promise<OpenSandbox | 'none' | null> {
  for (const actionID of openings) {
    try {
      return await openWithAction(plan, actionID, signal);
    } catch (error) {
      // Only a refusal says that this action may not, such as one whose answer was forgotten.
      if (!(error instanceof SendRefusedError)) {
        throw error;
      }
    }
  }

  return 'none';
}

export function openWithAction(
  plan: DesktopPlan,
  action: ActionID,
  signal?: AbortSignal,
): Promise<OpenSandbox | null> {
  return plan.sandboxes.open(DESKTOP_KEY, {
    action,
    whenMoving: 'refuse',
    ...(signal === undefined ? {} : { signal }),
  });
}

// Says hello to the guest, and first clears each site whose sign-in is to go, so nobody meets it.
export async function connectDesktop(
  plan: DesktopPlan,
  sandbox: OpenSandbox,
  context: Pick<OpeningContext, 'read' | 'write'> & { readonly signal?: AbortSignal },
): Promise<Desktop> {
  try {
    const nixie = await readRunID(plan, context);
    const firstTab = await context.read(readNextTab);

    const guest = await connectGuest(sandbox, {
      hello: { nixie, timeZone: plan.timeZone(), locale: plan.locale, firstTab },
      pageChecks: plan.pageChecks,
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    });

    await clearSites(guest, context);

    return {
      guest,
      sandbox,
      [Symbol.asyncDispose]: async () => {
        await guest.close();
        await sandbox.close();
      },
    };
  } catch (error) {
    await sandbox.close();

    throw error;
  }
}

async function readRunID(plan: DesktopPlan, context: Pick<OpeningContext, 'write'>) {
  plan.run.id ??= await context.write((tx) => Promise.resolve(tx.newID()));

  return plan.run.id;
}

// No tab gets a name that an earlier one had, so an act on a closed tab never reaches another.
async function readNextTab(tx: ReadTx<ComputerScope>): Promise<number> {
  const newest = await tx.db
    .selectFrom('computer_views')
    .select('tab_number')
    .orderBy('tab_number', 'desc')
    .limit(1)
    .executeTakeFirst();

  return (newest?.tab_number ?? 0) + 1;
}

async function clearSites(
  guest: GuestConnection,
  context: Pick<OpeningContext, 'read' | 'write'> & { readonly signal?: AbortSignal },
): Promise<void> {
  const noted = await context.read(readSitesToClear);

  if (noted.clearingIDs.length === 0) {
    return;
  }

  const reply = await guest.ask(
    { kind: 'clear-sites', origins: [...noted.origins] },
    { signal: context.signal ?? new AbortController().signal },
  );

  if (reply.kind !== 'done') {
    throw new SendRefusedError('a sign-in that is to go from the browser is still there');
  }

  await context.write(async (tx) => {
    for (const id of noted.clearingIDs) {
      await tx.forget({ type: CLEARING_SUBJECT_TYPE, id });
    }
  });
}
