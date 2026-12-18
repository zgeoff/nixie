import type { WorkerContext } from '@heynixie/kernel';
import { z } from 'zod';
import type { FirstModel, ModelsScope } from '../types.ts';
import { readConnection } from './read-connection.ts';
import type { Keyrings } from './read-connection.ts';

export const KEY_TAKEN = 'models.key-taken';
export const keyTakenClear = z.object({ provider: z.string(), digest: z.string() });

// Keeps the key that the deployment holds in a file. It takes the file's key once, and again only when
// the file changes, so a key the user pasted stays, and so does their disconnecting it.
export async function takeKey(
  context: WorkerContext<ModelsScope>,
  first: FirstModel,
  keyrings: Keyrings,
): Promise<void> {
  const provider = first.choice.provider;
  const keyring = keyrings[provider];

  if (first.readKey === undefined || keyring === undefined) {
    return;
  }

  const read = await first.readKey();

  const value = read.trim();

  await context.write(async (tx) => {
    const digest = tx.fingerprint(value);

    const taken = await tx.db
      .selectFrom('models_taken_key')
      .select('digest')
      .where('provider', '=', provider)
      .executeTakeFirst();

    if (taken?.digest === digest) {
      return;
    }

    const connection = await readConnection(tx, keyring);

    const kept =
      connection.ref === null
        ? { value, label: "set up with nixie's own settings" }
        : { ref: connection.ref, value };

    await keyring.put(tx, kept);

    await tx.append({
      kind: KEY_TAKEN,
      subject: tx.newSubject('models.login'),
      clear: { provider, digest },
    });
  });
}
