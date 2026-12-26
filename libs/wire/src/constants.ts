// Each frame on a guest's channel starts with its message's length, as a 4-byte big-endian integer.
export const FRAME_HEADER_BYTES = 4;

// The credential a guest holds in place of the real one. The broker on the guest's way out swaps
// it for the secret, so a guest never holds a real credential.
export const CREDENTIAL_STAND_IN = 'nixie-credential-stand-in';
