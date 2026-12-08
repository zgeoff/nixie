import type { ProviderResponse } from '@heynixie/connectors/connector';
import { refusePay } from './refuse-pay';
import { toProviderRefusal } from './to-provider-refusal';

export function refuseTapRequired(): ProviderResponse {
  return toProviderRefusal(
    refusePay(
      'TAP_REQUIRED',
      'the card is locked and its fresh tap is not held, so nothing was filled',
    ),
  );
}
