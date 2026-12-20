export type AddressCheck = (address: string) => boolean;

export interface IPAddress {
  readonly family: 4 | 6;
  readonly value: bigint;
}
