// Marks what the secrets service seals, so nothing else passes for one by its shape.
export const sealedSecretMark: unique symbol = Symbol('nixie.sealed-secret');
