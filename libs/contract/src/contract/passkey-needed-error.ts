// A feature holds data that only this passkey opens, so the revoke would lose it
export const passkeyNeededError = {
  message: 'Data that only this passkey opens depends on it, so it stays live until that data goes',
  status: 409,
};
