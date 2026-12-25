// What the handshake of the protocol's older form agreed on.
export interface OlderSession {
  readonly version: string;

  // null for a server that keeps none.
  readonly id: string | null;
}
