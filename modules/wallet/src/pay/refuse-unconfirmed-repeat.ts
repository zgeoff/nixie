import type { ProviderResponse } from '@heynixie/connectors/connector';
import { refusePay } from './refuse-pay';
import { toProviderRefusal } from './to-provider-refusal';

export function refuseUnconfirmedRepeat(): ProviderResponse {
  return toProviderRefusal(
    refusePay(
      'UNCONFIRMED_REPEAT',
      'an earlier payment of the same amount to this site became unconfirmed while this one waited, so nothing was filled. Call again to ask for approval',
    ),
  );
}
