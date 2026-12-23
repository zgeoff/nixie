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

  const code: unknown = 'code' in error ? error.code : undefined;

  return {
    error: isName(error.name) ? error.name : 'Error',
    ...(isName(code) ? { code: String(code) } : {}),
  };
}

const NAME = /^[\w.-]{1,64}$/u;

function isName(value: unknown): boolean {
  return (typeof value === 'string' || typeof value === 'number') && NAME.test(String(value));
}
