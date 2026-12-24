import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { readPasskeyLabels } from '../state/read-passkey-labels.ts';
import type { DeviceKit, DevicesOptions } from '../types.ts';

const passkeyView = z.object({
  passkeyID: z.string(),

  // null when the sealed label would not open.
  label: field.ownerText().nullable(),

  // Whether its keeper copies it to your other devices.
  isSynced: z.boolean(),
  allowedBy: z.enum(['host-code', 'passkey']),
  addedAtMs: field.time(),
  lastUsedAtMs: field.time().nullable(),
  endedAtMs: field.time().nullable(),

  // What only this passkey opens, in words, such as 2 locked secrets. While it names anything, the
  // passkey can't be removed.
  neededFor: z.array(z.string()),
});

// Every passkey ever added, oldest first. One that was removed stays, with when it ended.
export function buildListPasskeys(
  kit: DeviceKit,
  readPasskeyNeeds: DevicesOptions['readPasskeyNeeds'],
) {
  return kit.operation({
    description:
      'Lists the passkeys, oldest first, with what allowed each one, when it was last used, and when it was removed.',
    input: deviceInputs.none,
    output: z.array(passkeyView),
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the passkeys', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db
        .selectFrom('devices_passkeys')
        .selectAll()
        .orderBy('added_at_ms')
        .orderBy('passkey_id')
        .execute();

      const labels = await readPasskeyLabels(tx, rows);

      const needs: (readonly string[])[] = [];

      for (const row of rows) {
        const neededFor =
          row.ended_at_ms === null ? await readPasskeyNeeds?.(tx.wired, row.passkey_id) : undefined;

        needs.push(neededFor ?? []);
      }

      return done(
        rows.map((row, index) => ({
          passkeyID: row.passkey_id,
          label: labels[index] ?? null,
          isSynced: row.is_synced === 1,
          allowedBy: row.allowed_by,
          addedAtMs: row.added_at_ms,
          lastUsedAtMs: row.last_used_at_ms,
          endedAtMs: row.ended_at_ms,
          neededFor: [...(needs[index] ?? [])],
        })),
      );
    },
  });
}
