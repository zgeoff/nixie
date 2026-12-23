export interface IPAddress {
  readonly family: 4 | 6;
  readonly value: bigint;
}

export interface IPRange {
  readonly family: 4 | 6;
  readonly base: bigint;
  readonly prefix: number;
}

// Why nixie may not connect to the address, as the end of a sentence that names it, or null when it
// may.
export type FindAddressRefusal = (address: string) => string | null;
