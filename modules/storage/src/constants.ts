// Marks a handle that storage gave out, so no other object passes as a transaction.
export const transactionBrand: unique symbol = Symbol('storage transaction');
