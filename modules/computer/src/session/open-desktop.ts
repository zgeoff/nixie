import { SendRefusedError } from '@heynixie/kernel';
import type { ActionID, AttemptContext, Clock } from '@heynixie/kernel';
import type { OpenSandbox, PersistentSandboxes } from '@heynixie/sandboxes';
import { CLEARING_SUBJECT_TYPE, DESKTOP_KEY } from '../constants.ts';
import { readOpenings } from '../state/read-openings.ts';
import type { ComputerScope, PageChecks } from '../types.ts';
import { connectGuest } from './connect-guest.ts';
import { noteTabs } from './note-tabs.ts';
import { readDesktopFacts } from './read-desktop-facts.ts';
import type { DesktopFacts, DesktopRun, GuestConnection } from './types.ts';

export interface DesktopPlan {
  // Null for a nixie with no computer.
  readonly sandboxes: Pick<PersistentSandboxes, 'open'> | null;
  readonly pageChecks: PageChecks;
  readonly timeZone: () => string;
  readonly locale: string | null;

  // Names this start of nixie to the guest. Every connection of one start gives the same.
  readonly run: DesktopRun;

  // The acts that have the desktop open, and when the last one let go.
  readonly acts: { open: number; lastEndedAtMs: number };
  readonly now: () => number;
  readonly sleep: Clock['sleep'];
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
  signal: AbortSignal = context.signal,
): Promise<Desktop> {
  const end = startAct(plan);

  try {
    const sandbox = await (by === 'own'
      ? openOwn(plan, context, signal)
      : openLast(plan, context, signal));

    const desktop = await connectWith(plan, sandbox, { write: context.write, signal });

    return {
      ...desktop,
      [Symbol.asyncDispose]: async () => {
        try {
          await desktop[Symbol.asyncDispose]();
        } finally {
          end();
        }
      },
    };
  } catch (error) {
    end();
    throw error;
  }
}

// Counts an act on the desktop until the caller ends it.
export function startAct(plan: Pick<DesktopPlan, 'acts' | 'now'>): () => void {
  const acts = plan.acts;

  acts.open += 1;

  return () => {
    acts.open -= 1;
    acts.lastEndedAtMs = plan.now();
  };
}

// Reads what the connection needs, and forgets each site once it is clear.
export async function connectWith(
  plan: DesktopPlan,
  sandbox: OpenSandbox,
  context: Pick<OpeningContext, 'write'> & { readonly signal?: AbortSignal },
): Promise<Desktop> {
  const facts = await readFactsOrClose(plan, sandbox, context);

  return connectDesktop(plan, sandbox, {
    facts,
    ...(context.signal === undefined ? {} : { signal: context.signal }),
    onCleared: (clearingIDs) =>
      context.write(async (tx) => {
        for (const id of clearingIDs) {
          await tx.forget({ type: CLEARING_SUBJECT_TYPE, id });
        }
      }),
  });
}

async function readFactsOrClose(
  plan: DesktopPlan,
  sandbox: OpenSandbox,
  context: Pick<OpeningContext, 'write'>,
): Promise<DesktopFacts> {
  try {
    return await context.write((tx) => readDesktopFacts(tx, plan.run));
  } catch (error) {
    await sandbox.close();

    throw error;
  }
}

const MOVING =
  'the computer is moving to a new disk and cannot be used yet; try again in a few minutes';

async function openOwn(
  plan: DesktopPlan,
  context: OpeningContext,
  signal: AbortSignal,
): Promise<OpenSandbox> {
  const sandbox = await requireSandboxes(plan).open(DESKTOP_KEY, {
    attempt: context,
    whenMoving: 'refuse',
    signal,
  });

  if (sandbox === null) {
    throw new SendRefusedError(MOVING, { changed: 'nothing' });
  }

  return sandbox;
}

function requireSandboxes(plan: DesktopPlan): Pick<PersistentSandboxes, 'open'> {
  if (plan.sandboxes === null) {
    throw new SendRefusedError('this nixie has no computer', { changed: 'nothing' });
  }

  return plan.sandboxes;
}

async function openLast(
  plan: DesktopPlan,
  context: OpeningContext,
  signal: AbortSignal,
): Promise<OpenSandbox> {
  const openings = await context.read(readOpenings);
  const sandbox = await openWithLast(plan, openings, signal);

  if (sandbox === 'none') {
    throw new SendRefusedError('no page is open, so open one with computer_browser_open first', {
      changed: 'nothing',
    });
  }

  if (sandbox === null) {
    throw new SendRefusedError(MOVING, { changed: 'nothing' });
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
  return requireSandboxes(plan).open(DESKTOP_KEY, {
    action,
    whenMoving: 'refuse',
    ...(signal === undefined ? {} : { signal }),
  });
}

export interface Connecting {
  readonly facts: DesktopFacts;
  readonly signal?: AbortSignal;
  readonly onCleared: (clearingIDs: readonly string[]) => Promise<void>;
}

// Says hello to the guest, and first clears each site whose sign-in is to go, so nobody meets it.
export async function connectDesktop(
  plan: DesktopPlan,
  sandbox: OpenSandbox,
  connecting: Connecting,
): Promise<Desktop> {
  const facts = connecting.facts;
  const signal = connecting.signal ?? new AbortController().signal;

  try {
    const connected = await connectGuest(sandbox, {
      hello: {
        nixie: facts.nixie,
        timeZone: plan.timeZone(),
        locale: plan.locale,
        firstTab: plan.run.lastTab + 1,
      },
      pageChecks: plan.pageChecks,
      signal,
    });

    plan.run.hasNewDisk ||= connected.isNewDisk;

    const guest: GuestConnection = {
      ...connected,
      ask: async (ask, options) => {
        const reply = await connected.ask(ask, options);

        noteTabs(plan.run, reply);

        return reply;
      },
    };

    await clearSites(guest, facts, signal);

    if (facts.clearingIDs.length > 0) {
      await connecting.onCleared(facts.clearingIDs);
    }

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

async function clearSites(
  guest: GuestConnection,
  facts: DesktopFacts,
  signal: AbortSignal,
): Promise<void> {
  if (facts.origins.length === 0) {
    return;
  }

  const reply = await guest.ask({ kind: 'clear-sites', origins: [...facts.origins] }, { signal });

  if (reply.kind !== 'done') {
    throw new SendRefusedError('a sign-in that is to go from the browser is still there', {
      changed: 'nothing',
    });
  }
}
