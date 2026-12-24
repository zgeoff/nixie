import { isRecord } from '@zgeoff/std';
import type { InstalledOperation, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { collectStrings } from './collect-strings.ts';
import { ACTION_DESCRIBED } from './constants.ts';
import { isUnreadableRecord } from './is-unreadable-record.ts';
import { parseActInput } from './parse-act-input.ts';
import { parseActionClear } from './parse-action-clear.ts';
import { readActionInput } from './read-action-input.ts';
import type { ActDeps } from './types.ts';

type DoneResult = Extract<ActionResult, { readonly kind: 'done' }>;

// A done result with the words of what the action changed. No record of a result keeps them, so a
// forget of the input takes them too.
export async function resolveChanged(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  done: DoneResult,
): Promise<DoneResult> {
  if (done.isPrivate === true) {
    return done;
  }

  try {
    const changed = await readChangedText(deps, ktx, done.actionID);

    return changed === null ? done : { ...done, changed };
  } catch (error) {
    // A damaged description or input never holds back the result beside it.
    if (isUnreadableRecord(error)) {
      return done;
    }

    throw error;
  }
}

// The content of the input that the action ran with, or null when it changed no data, when any of its
// words are private, and when its input is gone. An action that kept no description gives none,
// because nothing says that its words are public.
async function readChangedText(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<string | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select([
      'operation',
      'started_event_id',
      'input_event_id',
      'described_event_id',
      'is_summary_private',
      'has_private_line',
    ])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  const installed = row === undefined ? undefined : deps.context.operations.get(row.operation);

  if (
    row === undefined ||
    installed === undefined ||
    row.described_event_id === null ||
    row.is_summary_private === 1 ||
    row.has_private_line === 1
  ) {
    return null;
  }

  const described = await deps.context.log.readEnvelope(ktx.tx, row.described_event_id);

  if (
    described === null ||
    parseActionClear(ACTION_DESCRIBED, described.clear).changesData !== true
  ) {
    return null;
  }

  const read = await readActionInput(deps.context.log, ktx.tx, {
    startedEventID: row.started_event_id,
    editedEventID: row.input_event_id,
  });

  if (read.input.kind !== 'present') {
    return null;
  }

  // The action ran on what its schema made of the input, such as a trimmed text or a default.
  const parsed = parseActInput(installed.operation, read.input.value);

  return parsed.kind === 'parsed'
    ? deps.context.scrubText(collectContent(installed, parsed.value).join('\n'))
    : null;
}

// An operation that names no content fields counts every field as content, as the policy does.
function collectContent(installed: InstalledOperation, input: unknown): readonly string[] {
  const fields = installed.operation.content;

  return fields === undefined || !isRecord(input)
    ? collectStrings(input)
    : fields.flatMap((field) => collectStrings(input[field]));
}
