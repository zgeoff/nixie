import type { ContractClient } from '@heynixie/contract';

// Whether the vault holds this recovery copy now, read back from a new setup challenge, which asks
// for no tap. False when the vault holds another copy or the read fails, so a recovery code shows
// only while the vault holds the copy that the code opens.
export async function probeRecoveryCopy(
  client: ContractClient,
  recoveryCopy: string,
): Promise<boolean> {
  try {
    const challenge = await client.passkeys.challenge({
      for: { kind: 'locked_answer', op: 'set_up' },
    });

    return challenge.lock?.recoveryCopy === recoveryCopy;
  } catch {
    return false;
  }
}
