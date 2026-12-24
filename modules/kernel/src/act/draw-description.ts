import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { Description, Question } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { parsePlainData } from './parse-plain-data.ts';
import type { ActDeps, CardContacts } from './types.ts';

export interface DrawnQuestion {
  readonly description: Question['description'];
  readonly expiresAtMs: number | null;

  // The subjects the drawing read, so a forget of one erases the card that shows it.
  readonly reads: readonly SubjectRef[];
}

export interface DrawRequest {
  readonly installed: InstalledOperation;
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
  const reads: SubjectRef[] = contacts.fields.length === 0 ? [] : [...contacts.reads];

  const ftx = buildFeatureReadTx(
    tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: 'kernel',
        nowMs: deps.context.clock.now(),
        reads,
        writes: null,
      },
    ),
  );

  const expiresAtMs = await readExpiry(installed, value, ftx);

  try {
    const drawn = await installed.operation.describe(value, ftx);

    const own = buildWithoutFileFacts(drawn);
    const readable = findReadableEdit(own, installed.operation.content);

    // A rule offered on the card would repeat the words of an input that content leaves out.
    if (readable !== undefined) {
      throw new Error(
        `${installed.name} edits ${readable} on a private line, so content must list it`,
      );
    }

    // Last, so each field keeps the place an edit names it by.
    const description = { ...own, fields: [...own.fields, ...contacts.fields] };

    // A card that shows a file copies what the file is, so a forget of the file erases the card.
    for (const field of description.fields) {
      if ('file' in field) {
        reads.push({ type: field.file.type, id: field.file.id });
      }
    }

    const plain = parsePlainData({ description, contacts: contacts.contacts });

    if (plain.kind === 'invalid') {
      return { description: { kind: 'failed' }, expiresAtMs, reads };
    }

    const version = buildInputDigest(
      `${installed.name}#describe`,
      plain.input,
      deps.env.fingerprint,
    );

    return { description: { kind: 'drawn', value: description, version }, expiresAtMs, reads };
  } catch {
    return { description: { kind: 'failed' }, expiresAtMs, reads };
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
            ...(field.isPrivate === undefined ? {} : { isPrivate: field.isPrivate }),
          }
        : field,
    ),
  };
}

// The input that a private line edits and that a rule may read, or undefined. An operation that leaves
// content out keeps every input from the rules.
function findReadableEdit(
  description: Description,
  content: readonly string[] | undefined,
): string | undefined {
  const edited = description.fields.flatMap((field) =>
    field.isPrivate === true && 'edit' in field && field.edit !== undefined
      ? [String(field.edit.path[0])]
      : [],
  );

  return content === undefined ? undefined : edited.find((name) => !content.includes(name));
}
