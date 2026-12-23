import type { ChosenModel } from '@heynixie/agent';
import { SecretRefusedError } from '@heynixie/secrets';
import type { SecretHandle } from '@heynixie/secrets';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import { match } from 'ts-pattern';

// Sends with the sealed key. A key that secrets won't place reads as the provider's own refusal, so
// an adapter reports it with no knowledge of secrets.
export function makeSend<Profile>(
  credential: SecretHandle | undefined,
  ref: string | null,
): ChosenModel<Profile>['send'] {
  if (credential === undefined || ref === null) {
    return (network, url, init) =>
      network.fetch(url, { ...init, headers: pickOwnHeaders(new Headers(init.headers)) });
  }

  return async (network, url, init) => {
    try {
      return await network.fetch(url, { ...init, secret: credential.seal(ref) });
    } catch (error) {
      const status = error instanceof SecretRefusedError ? pickRefusalStatus(error) : null;

      if (status === null) {
        throw error;
      }

      return new Response(null, { status });
    }
  };
}

// A server that takes no key may still refuse one that it doesn't know, so the stand-in stays here.
function pickOwnHeaders(headers: Headers): Headers {
  return new Headers([...headers].filter(([, value]) => !value.includes(CREDENTIAL_STAND_IN)));
}

function pickRefusalStatus(error: SecretRefusedError): number | null {
  return match(error.why)
    .with('ended', 'missing', () => 401)
    .with('renewal-failed', () => 503)
    .with('not-allowed', () => null)
    .exhaustive();
}
