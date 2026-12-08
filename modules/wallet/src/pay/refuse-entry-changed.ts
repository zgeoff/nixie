import type { ProviderResponse } from '@heynixie/connectors/connector';
import { refusePay } from './refuse-pay';
import { toProviderRefusal } from './to-provider-refusal';

export function refuseEntryChanged(account: string): ProviderResponse {
  return toProviderRefusal(
    refusePay(
      'ENTRY_CHANGED',
      `${account} changed after it was approved, so nothing was filled. Ask again`,
    ),
  );
}
