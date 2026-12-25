import { renderLastError } from './render-last-error.ts';

export interface StartedFailed {
  readonly name: string;
  readonly text: string;
  readonly lastError: string | null;
}

export function renderStartedFailed(news: StartedFailed): string {
  return `The task "${news.name}", which you started, failed and did no more work.\n\n${news.text}${renderLastError(news.lastError)}`;
}
