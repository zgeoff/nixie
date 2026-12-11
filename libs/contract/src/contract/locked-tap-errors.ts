// What an answer on a call that reads a locked secret refuses with when the tap passed but what it
// carries does not open the secret: the entry key, or the PRF output for an entry locked for its own
// passkeys. A refusal changes nothing, so a retry with a fresh tap runs every check again.
export const lockedTapErrors = {
  NO_PRF: {
    message: 'The passkey returned no PRF output, so it cannot open a locked entry',
  },
  PRF_MISMATCH: { message: 'The PRF output is not from the passkey that answered' },
  NO_COPY: { message: 'This passkey holds no copy' },
  KEY_MISMATCH: { message: 'This key does not open the entry' },
} as const;
