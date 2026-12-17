const declinedKey: unique symbol = Symbol('nixie.declined');

export interface Declined<R> {
  readonly [declinedKey]: true;
  readonly value: R;
}

export function declined<R>(value: R): Declined<R> {
  return { [declinedKey]: true, value };
}

export function isDeclined<R>(value: R | Declined<R>): value is Declined<R> {
  return typeof value === 'object' && value !== null && declinedKey in value;
}
