import type { ReadTx } from '@heynixie/kernel';
import type { CallParts, CallRow, CallsScope } from '../types.ts';

export async function readSpeech(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings'>,
  call?: CallRow,
) {
  const speech = parts.options.speech;

  if (call === undefined) {
    const saved = await parts.settings.read(tx);
    const account = await speech.resolve(tx.wired, saved.values);

    return account !== null && 'open' in account ? account : null;
  }

  if (call.connection_id === null || call.grant_id === null) {
    return null;
  }

  const account = await speech.resolve(tx.wired, {
    connectionID: call.connection_id,
    grantID: call.grant_id,
    model: call.model,
  });

  return account !== null &&
    'open' in account &&
    account.origin === call.origin &&
    account.provider === call.provider
    ? account
    : null;
}
