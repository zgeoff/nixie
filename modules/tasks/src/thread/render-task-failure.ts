import type { TurnFailure } from '@heynixie/agent';

// Long enough for any error a model API gives, and short enough that an HTML error page from a proxy
// can't fill the reader's context.
const MAX_ERROR_CHARS = 2000;

// Why a task's turn failed, for its report, with the provider's last error as outside text.
export function renderTaskFailure(
  failure: TurnFailure,
  renderOutsideText: (text: string) => string,
): string {
  if (failure.lastError === null) {
    return failure.text;
  }

  const lastError =
    failure.lastError.length > MAX_ERROR_CHARS
      ? `${failure.lastError.slice(0, MAX_ERROR_CHARS)} (cut)`
      : failure.lastError;

  return `${failure.text} The last error:\n${renderOutsideText(lastError)}`;
}
