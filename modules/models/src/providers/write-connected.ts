import type { WriteTx } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import { PROVIDER_KINDS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import { writeProviderEvent } from './write-provider-event.ts';

interface NewConnection {
  readonly provider: string;
  readonly credential: SecretHandle;

  // The credential's own, or null when none is kept yet.
  readonly ref: string | null;
  readonly key: string;
  readonly label: string;
  readonly by: 'you' | 'deployment';
  readonly actionID: string | null;
  readonly lastDay: string | undefined;

  // Where a key of the deployment goes.
  readonly origin?: string;
}

const FINGERPRINT_LENGTH = 8;

// Keeps a provider's key and that it is connected, in one commit. A new key takes the place of the
// old one under the same ref, so the old one works until then.
export async function writeConnected(
  tx: WriteTx<ModelsScope>,
  connection: NewConnection,
): Promise<void> {
  const secret =
    connection.ref === null
      ? { value: connection.key, label: connection.label }
      : { ref: connection.ref, value: connection.key };

  await connection.credential.put(tx, secret);

  await writeProviderEvent(tx, {
    kind: PROVIDER_KINDS.connected,
    clear: {
      provider: connection.provider,
      by: connection.by,
      actionID: connection.actionID,
      fingerprint: tx.fingerprint(connection.key).slice(0, FINGERPRINT_LENGTH),
      ...(connection.lastDay === undefined ? {} : { lastDay: connection.lastDay }),
      ...(connection.origin === undefined ? {} : { origin: connection.origin }),
    },
  });
}
