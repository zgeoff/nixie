import { ERROR_STATUS_MAP } from './error-status-map';

const unmappedStatus = 500;

// oRPC 2.0 answers 400 for a code that its handler's status map leaves out, and reads the map
// through `Object.hasOwn`. Give a handler this table, which answers 500 for any such code, as an
// error that no contract declares must. Pass it as it is: a spread copy loses the 500.
export const HANDLER_ERROR_STATUS_MAP: Readonly<Record<string, number>> = new Proxy(
  { ...ERROR_STATUS_MAP },
  {
    get: (table, key) => (typeof key === 'string' ? getStatus(table, key) : undefined),
    getOwnPropertyDescriptor: (table, key) =>
      typeof key === 'string'
        ? {
            configurable: true,
            enumerable: Object.hasOwn(table, key),
            value: getStatus(table, key),
            writable: false,
          }
        : undefined,
  },
);

function getStatus(table: Readonly<Record<string, number>>, code: string): number {
  return Object.hasOwn(table, code) ? (table[code] ?? unmappedStatus) : unmappedStatus;
}
