import { inspect } from 'node:util';

const brand: unique symbol = Symbol('nixie.secrets.sealed');

// Stands for one secret in a request, on a socket or in a page. It holds nothing, so a transport
// that ignores it sends nothing. It has no text and no JSON form, so it can't leak, and nothing can
// bring one back.
export interface SealedSecret {
  readonly [brand]: true;
}

const SHOWN = '[a sealed secret]';

// Only the service that made it knows which secret it is for, so one made elsewhere opens nothing.
export function createSealedSecret(): SealedSecret {
  return Object.freeze({
    [brand]: true as const,
    toString: refuseText,
    toJSON: refuseText,
    [Symbol.toPrimitive]: refuseText,
    [inspect.custom]: () => SHOWN,
  });
}

function refuseText(): never {
  throw new TypeError(`${SHOWN} has no text: pass it as secret to a fetch, a socket or a page`);
}
