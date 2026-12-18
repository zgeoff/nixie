import { inspect } from 'node:util';

const brand: unique symbol = Symbol('nixie.secrets.key');

// Stands for one secret in a request, on a socket or in a page. It holds nothing, so a transport that
// ignores it sends nothing. It has no text or JSON form, so it can't leak and nothing can bring one back.
export interface SecretKey {
  readonly [brand]: true;
}

const SHOWN = '[a key to a secret]';

// Only the service that made it knows which secret it is for, so one made elsewhere opens nothing.
export function createSecretKey(): SecretKey {
  return Object.freeze({
    [brand]: true as const,
    toString: refuse,
    toJSON: refuse,
    [Symbol.toPrimitive]: refuse,
    [inspect.custom]: () => SHOWN,
  });
}

function refuse(): never {
  throw new TypeError(`${SHOWN} has no text: pass it as key to a fetch, a socket or a page`);
}
