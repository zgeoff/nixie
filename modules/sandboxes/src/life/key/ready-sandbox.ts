import { RUNTIME_WAIT_MS } from '../../constants.ts';
import type { PersistentKind } from '../../types.ts';
import { createSandbox } from '../create-sandbox.ts';
import type { CreatedSandbox } from '../create-sandbox.ts';
import { removeSandbox } from '../remove-sandbox.ts';
import type { SandboxLife } from '../types.ts';
import { waitWithin } from '../wait-within.ts';
import { isSameSpec } from './is-same-spec.ts';
import { removeWhenMade } from './remove-when-made.ts';
import type { NotedSandbox, Opened } from './types.ts';
import { wakeSandbox } from './wake-sandbox.ts';
import type { WakeRequest } from './wake-sandbox.ts';
import { writeSwitch } from './write-switch.ts';

export interface ReadyRequest extends WakeRequest {
  readonly kind: PersistentKind;

  // The key's sandbox now, or null when it has none.
  readonly noted: NotedSandbox | null;
}

// The key's sandbox, awake: the one it has, or a new one.
export async function readySandbox(
  life: SandboxLife,
  request: ReadyRequest,
): Promise<Pick<Opened, 'id' | 'guest' | 'isNew'>> {
  const current = await resolveUsable(life, request.kind, request.noted, request.signal);

  const old = current === null ? null : await wakeSandbox(life, current, request);

  // One whose files matter stays in use until a move has carried them.
  if (
    current !== null &&
    old !== null &&
    (request.kind.carryOver !== null || isSameSpec(current.spec, request.fresh.spec))
  ) {
    return { id: current.id, guest: old, isNew: false };
  }

  const made: { created: CreatedSandbox | null } = { created: null };

  try {
    made.created = await createSandbox(life, request.fresh, request.answer, {
      signal: request.signal,
      giveUp: (id, late) => {
        void removeWhenMade(life, id, late.creating);
      },
    });

    await writeSwitch(life, made.created.id, current?.id ?? null);
  } catch (error) {
    // A create that failed removes what it began itself.
    if (made.created !== null) {
      await removeSandbox(life, made.created.id);
    }

    if (current !== null && old !== null) {
      request.sleepUnheld(current.id, Promise.resolve());
    }

    throw error;
  }

  const created = made.created;

  if (current !== null) {
    await removeSandbox(life, current.id);
  }

  return { ...created, isNew: true };
}

// The sandbox to use, past a sleep that may still land on it. One with nothing to carry over is given
// up, and one whose files matter is waited for.
async function resolveUsable(
  life: SandboxLife,
  kind: PersistentKind,
  noted: NotedSandbox | null,
  signal?: AbortSignal,
): Promise<NotedSandbox | null> {
  const late = noted === null ? undefined : life.lateSleeps.get(noted.id);

  if (noted === null || late === undefined) {
    return noted;
  }

  if (kind.carryOver === null) {
    await life.notes.leaving(noted.id);

    return null;
  }

  await waitWithin(late, { clock: life.clock, limitMs: RUNTIME_WAIT_MS, signal });

  return noted;
}
