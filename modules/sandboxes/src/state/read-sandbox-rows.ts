import type { ReadTx } from '@heynixie/kernel';
import type { SandboxRow, SandboxesScope, SandboxesTables } from '../types.ts';
import { SANDBOX_SCHEMAS } from './sandbox-schemas.ts';

export async function readSandboxRows(
  tx: Pick<ReadTx<SandboxesScope>, 'db'>,
): Promise<readonly SandboxRow[]> {
  const rows = await tx.db.selectFrom('sandboxes_sandboxes').selectAll().execute();

  return rows.map((row) => toSandboxRow(row));
}

export async function readKeyRows(
  tx: Pick<ReadTx<SandboxesScope>, 'db'>,
  kind: string,
  key: string,
): Promise<readonly SandboxRow[]> {
  const rows = await tx.db
    .selectFrom('sandboxes_sandboxes')
    .selectAll()
    .where('kind', '=', kind)
    .where('key', '=', key)
    .execute();

  return rows.map((row) => toSandboxRow(row));
}

function toSandboxRow(row: SandboxesTables['sandboxes_sandboxes']): SandboxRow {
  return {
    id: row.sandbox_id,
    kind: row.kind,
    key: row.key,
    state: row.state,
    spec: SANDBOX_SCHEMAS.spec.parse(JSON.parse(row.spec)),
    matters: row.matters === 1,
    isAwake: row.is_awake === 1,
    sleptAtMs: row.slept_at_ms,
  };
}
