import type { ChosenModel } from '@heynixie/agent';
import { SecretRefusedError } from '@heynixie/secrets';
import type { SealedSecret } from '@heynixie/secrets';
import { match } from 'ts-pattern';

// Sends with the sealed key. A key that secrets won't place reads as the provider's own refusal, so
// an adapter reports it with no knowledge of secrets.
export function makeSend<Profile>(secret: SealedSecret): ChosenModel<Profile>['send'] {
  return async (network, url, init) => {
    try {
      return await network.fetch(url, { ...init, secret });
    } catch (error) {
      const status = error instanceof SecretRefusedError ? pickRefusalStatus(error) : null;

      if (status === null) {
        throw error;
      }

      return new Response(null, { status });
    }
  };
}

function pickRefusalStatus(error: SecretRefusedError): number | null {
  return match(error.why)
    .with('ended', 'missing', () => 401)
    .with('renewal-failed', () => 503)
    .with('not-allowed', () => null)
    .exhaustive();
}
