import { inspect } from 'node:util';
import { sealedSecretMark } from '@heynixie/kernel';
import type { SealedSecret } from '@heynixie/kernel';

const SHOWN = '[a sealed secret]';

// It holds nothing, so a transport that ignores it sends nothing, and it has no text and no JSON form,
// so it can't leak. Only the service that made it knows which secret it is for, so one made elsewhere
// opens nothing.
export function createSealedSecret(): SealedSecret {
  return Object.freeze({
    [sealedSecretMark]: true as const,
    toString: refuseText,
    toJSON: refuseText,
    [Symbol.toPrimitive]: refuseText,
    [inspect.custom]: () => SHOWN,
  });
}

function refuseText(): never {
  throw new TypeError(`${SHOWN} has no text: pass it as secret to a fetch, a socket or a page`);
}
