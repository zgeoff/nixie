// What an answer on a call that reads a locked secret needs besides the passkey tap: the PRF output
// of that tap, from a passkey that holds a copy of the secret's key. A refusal changes nothing, so a
// retry with a fresh tap runs every check again.
export const lockedTapErrors = {
  NO_PRF: {
    message: 'The passkey returned no PRF output, so it cannot open a locked entry',
    status: 409,
  },
  PRF_MISMATCH: { message: 'The PRF output is not from the passkey that answered', status: 400 },
  NO_COPY: { message: 'This passkey holds no copy of the entry', status: 403 },
} as const;
