export interface ErrorFields {
  // The error's class, such as TypeError, or the type of a thrown value that is no error.
  readonly error: string;
  readonly code?: string;
}

// What a line may say of an error. Its message stays out, because it can quote a page or an address,
// and so does a class or a code that reads as a sentence.
export function toErrorFields(error: unknown): ErrorFields {
  if (!(error instanceof Error)) {
    return { error: typeof error };
  }

  // A thrown value may answer a read with a throw, which must not replace the failure in hand.
  try {
    const code: unknown = 'code' in error ? error.code : undefined;

    return {
      error: pickClass(error),
      ...(isName(code) ? { code: String(code) } : {}),
    };
  } catch {
    return { error: 'Error' };
  }
}

// A subclass that sets no name still answers Error to it.
function pickClass(error: Error): string {
  return (
    [error.name, error.constructor.name].find((name) => name !== 'Error' && isName(name)) ?? 'Error'
  );
}

// Such as TypeError, ECONNRESET or 404.
const NAME = /^(?:[A-Z]\w{0,63}|\d{1,6})$/u;

function isName(value: unknown): boolean {
  return (typeof value === 'string' || typeof value === 'number') && NAME.test(String(value));
}
