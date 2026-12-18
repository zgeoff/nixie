import type { WriteTx } from '@heynixie/kernel';
import type { RuntimeSpec } from '@heynixie/sandbox';
import { SANDBOX_KINDS, SANDBOX_SUBJECT_TYPE } from '../constants.ts';
import type { SandboxesScope } from '../types.ts';
import { readKeyRows, readSandboxRows } from './read-sandbox-rows.ts';

// What the service keeps of its sandboxes, as events. Each runs in the transaction it is given.
export const writeNotes = {
  began: writeBegan,
  ready: writeReady,
  leaving: writeLeaving,
  keyRemoved: writeKeyRemoved,
  gone: writeGone,
} as const;

export interface NewSandbox {
  // <feature>.<name>
  readonly kind: string;
  readonly key: string | null;
  readonly spec: RuntimeSpec;
  readonly matters: boolean;
}

// Notes a sandbox before the runtime makes it, so a crash can never leave one that nixie forgot.
async function writeBegan(tx: WriteTx<SandboxesScope>, sandbox: NewSandbox): Promise<string> {
  const subject = tx.newSubject(SANDBOX_SUBJECT_TYPE);

  await tx.append({
    kind: SANDBOX_KINDS.began,
    subject,
    clear: {
      kind: sandbox.kind,
      key: sandbox.key,
      spec: JSON.stringify(sandbox.spec),
      matters: sandbox.matters,
    },
  });

  return subject.id;
}

// Puts a kept sandbox in its key's place, and sends away the one that had it, in one step. False
// when the key was given up meanwhile.
async function writeReady(
  tx: WriteTx<SandboxesScope>,
  id: string,
  replaces: string | null,
): Promise<boolean> {
  const row = await tx.db
    .selectFrom('sandboxes_sandboxes')
    .select('state')
    .where('sandbox_id', '=', id)
    .executeTakeFirst();

  if (row?.state !== 'began') {
    return false;
  }

  await tx.append({
    kind: SANDBOX_KINDS.ready,
    subject: { type: SANDBOX_SUBJECT_TYPE, id },
    clear: { replaces },
  });

  return true;
}

async function writeLeaving(tx: WriteTx<SandboxesScope>, ids: readonly string[]): Promise<void> {
  for (const row of await readSandboxRows(tx)) {
    if (ids.includes(row.id) && row.state !== 'leaving') {
      await tx.append({
        kind: SANDBOX_KINDS.leaving,
        subject: { type: SANDBOX_SUBJECT_TYPE, id: row.id },
      });
    }
  }
}

async function writeKeyRemoved(
  tx: WriteTx<SandboxesScope>,
  kind: string,
  key: string,
): Promise<void> {
  const rows = await readKeyRows(tx, kind, key);

  await writeLeaving(
    tx,
    rows.map((row) => row.id),
  );
}

async function writeGone(tx: WriteTx<SandboxesScope>, id: string): Promise<void> {
  const rows = await readSandboxRows(tx);

  if (rows.some((row) => row.id === id)) {
    await tx.append({ kind: SANDBOX_KINDS.gone, subject: { type: SANDBOX_SUBJECT_TYPE, id } });
  }
}
