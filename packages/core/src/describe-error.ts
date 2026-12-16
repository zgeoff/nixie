// Every failure core reports carries a reason, even when the error has an empty message.
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.trim() !== '') {
      return error.message;
    }

    return error.name.trim() === '' ? 'an error with no message' : `${error.name} with no message`;
  }

  const text = String(error);

  return text.trim() === '' ? 'an error with no message' : text;
}
