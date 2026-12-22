// Long enough for any error a model API gives, and short enough that an HTML error page from a proxy
// can't fill the reader's context.
const MAX_ERROR_CHARS = 2000;

export function cutLastError(text: string): string {
  return text.length > MAX_ERROR_CHARS ? `${text.slice(0, MAX_ERROR_CHARS)} (cut)` : text;
}
