// What an answer on a call that reads a locked secret refuses with when the tap passed but what it
// carries does not open the secret: the entry key, or the PRF output for an entry locked for its own
// passkeys. A refusal changes nothing, so a retry with a fresh tap runs every check again.
export const lockedTapErrors = {
  NO_PRF: {
    message: 'The passkey returned no PRF output, so it cannot open a locked entry',
    status: 409,
  },
  PRF_MISMATCH: { message: 'The PRF output is not from the passkey that answered', status: 400 },
  NO_COPY: { message: 'This passkey holds no copy', status: 403 },
  KEY_MISMATCH: { message: 'This key does not open the entry', status: 403 },
} as const;
