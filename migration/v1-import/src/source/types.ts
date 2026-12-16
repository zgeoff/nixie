export type V1Value = string | number | bigint | Uint8Array | null;

// A read-only v1 database. Rows come back untyped; each reader parses the columns it uses.
export interface V1Database {
  readonly all: (text: string, ...params: V1Value[]) => unknown[];
  readonly get: (text: string, ...params: V1Value[]) => unknown;
  readonly close: () => void;
}
