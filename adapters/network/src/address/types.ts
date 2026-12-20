export type AddressCheck = (address: string) => boolean;

export interface AddressRule {
  readonly check: AddressCheck;
  readonly refusal: string;
}

export interface IPAddress {
  readonly family: 4 | 6;
  readonly value: bigint;
}
