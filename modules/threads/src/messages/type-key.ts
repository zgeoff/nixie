// Holds the type that declared a message, so a runner checks a message against a type it imports.
// Only this package holds the symbol.
export const typeKey: unique symbol = Symbol('nixie.threads.message-type');
