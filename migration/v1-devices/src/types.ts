// One row of v1's passkeys table, with the records of its start and its end.
export interface V1Passkey {
  readonly passkeyID: string;
  readonly credentialID: string;
  readonly publicKey: Uint8Array;
  readonly origin: string;
  readonly signCount: number;
  readonly isBackedUp: boolean;
  readonly label: string;

  // the passkey whose tap allowed it, or 'code'
  readonly authorizedBy: string;
  readonly registeredAtMs: number;
  readonly lastUsedAtMs: number | null;
  readonly revokedAtMs: number | null;

  // Null when v1 holds no such record, as after a reset, which keeps each live passkey alone.
  readonly registeredSequence: number | null;
  readonly revokedSequence: number | null;

  // the ID of a v1 sign-in, 'host', or null with no record
  readonly revokedBy: string | null;
}
