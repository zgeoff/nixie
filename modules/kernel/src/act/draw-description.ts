import type { ReadTransaction } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { ActionID, Description, Question } from '../types.ts';
import { buildActionOrigin } from './build-action-origin.ts';
import { buildJSONDigest } from './build-json-digest.ts';
import { parsePlainData } from './parse-plain-data.ts';
import type { ActDeps, ActionAsker, CardContacts } from './types.ts';

export interface DrawnQuestion {
  readonly description: Question['description'];
  readonly expiresAtMs: number | null;
}

export interface DrawRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly asker: ActionAsker;
  readonly value: unknown;

  // The lines that name where the requests go, which the kernel adds to the operation's own.
  readonly cardContacts: CardContacts;
}

// Draws what the person answering sees, from the store as it stands. A version digest lets an
// answer prove it saw this drawing; a description that fails to draw is recorded as failed.
export async function drawDescription(
  deps: ActDeps,
  tx: ReadTransaction,
  request: DrawRequest,
): Promise<DrawnQuestion> {
  const installed = request.installed;
  const value = request.value;
  const contacts = request.cardContacts;

  const ftx = buildFeatureReadTx(
    tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: 'kernel',
        nowMs: deps.context.clock.now(),
        reads: null,
        writes: null,
        actionID: request.actionID,
      },
    ),
  );

  const expiresAtMs = await readExpiry(installed, value, ftx);

  try {
    const action = buildActionOrigin(deps.context.operations, request.asker);

    const drawn = await installed.operation.describe(value, ftx, action);

    const own = buildWithoutFileFacts(drawn);

    // Last, so each field keeps the place an edit names it by.
    const description = { ...own, fields: [...own.fields, ...contacts.fields] };
    const plain = parsePlainData({ description, contacts: contacts.contacts });

    if (plain.kind === 'invalid') {
      return { description: { kind: 'failed' }, expiresAtMs };
    }

    const version = buildJSONDigest(
      `${installed.name}#describe`,
      plain.input,
      deps.env.fingerprint,
    );

    return { description: { kind: 'drawn', value: description, version }, expiresAtMs };
  } catch {
    return { description: { kind: 'failed' }, expiresAtMs };
  }
}

async function readExpiry(
  installed: InstalledOperation,
  value: unknown,
  ftx: ReturnType<typeof buildFeatureReadTx>,
): Promise<number | null> {
  try {
    const expiresAtMs = await installed.operation.expiresAtMs?.(value, ftx);

    return expiresAtMs ?? null;
  } catch {
    // An expiry that fails to compute expires the question at once, so no approval outlives it.
    return ftx.nowMs;
  }
}

// The kernel reads a file's name and type in each time it lists the card, so the facts an operation
// gives are dropped, and a rename never makes the card stale.
function buildWithoutFileFacts(description: Description): Description {
  return {
    ...description,
    fields: description.fields.map((field) =>
      'file' in field
        ? {
            label: field.label,
            file: field.file,
            ...(field.point === undefined ? {} : { point: field.point }),
          }
        : field,
    ),
  };
}
