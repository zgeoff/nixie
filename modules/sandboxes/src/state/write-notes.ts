import type { WriteTx } from '@heynixie/kernel';
import type { RuntimeSpec } from '@heynixie/sandbox';
import { SANDBOX_KINDS, SANDBOX_SUBJECT_TYPE } from '../constants.ts';
import type { SandboxesScope } from '../types.ts';
import { readKeyRows, readSandboxRows } from './read-sandbox-rows.ts';

// What the service keeps of its sandboxes, as events. Each runs in the transaction it is given.
export const writeNotes = {
  began: writeBegan,
  ready: writeReady,
  slept: writeSlept,
  woken: writeWoken,
  leaving: writeLeaving,
  keyRemoved: writeKeyRemoved,
  gone: writeGone,
} as const;

export interface NewSandbox {
  // <owner>.<name>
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

// Puts a persistent sandbox in its key's place, and sends away the one that had it, in one step.
// False when the key was given up meanwhile, or the one it replaces no longer has the key.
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

  if (replaces !== null) {
    const old = await tx.db
      .selectFrom('sandboxes_sandboxes')
      .select('state')
      .where('sandbox_id', '=', replaces)
      .executeTakeFirst();

    if (old?.state !== 'ready') {
      return false;
    }
  }

  await tx.append({
    kind: SANDBOX_KINDS.ready,
    subject: { type: SANDBOX_SUBJECT_TYPE, id },
    clear: { replaces },
  });

  return true;
}

// Each writes only a change, so a second sleep of one asleep, as a restart's clean-up does, has no
// record.
async function writeSlept(tx: WriteTx<SandboxesScope>, id: string): Promise<void> {
  await writeAwake(tx, id, false);
}

async function writeAwake(
  tx: WriteTx<SandboxesScope>,
  id: string,
  isAwake: boolean,
): Promise<void> {
  const rows = await readSandboxRows(tx);

  if (rows.some((row) => row.id === id && row.isAwake !== isAwake)) {
    await tx.append({
      kind: isAwake ? SANDBOX_KINDS.woken : SANDBOX_KINDS.slept,
      subject: { type: SANDBOX_SUBJECT_TYPE, id },
    });
  }
}

async function writeWoken(tx: WriteTx<SandboxesScope>, id: string): Promise<void> {
  await writeAwake(tx, id, true);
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
  onGone: () => void,
): Promise<void> {
  const rows = await readKeyRows(tx, kind, key);

  tx.afterCommit(onGone);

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
