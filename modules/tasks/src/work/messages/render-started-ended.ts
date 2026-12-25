import type { EndedAs } from './ended-as.ts';
import { renderEndedAs } from './ended-as.ts';

export interface StartedEnded {
  // null once it was forgotten.
  readonly name: string | null;
  readonly state: EndedAs;

  // Why, in the task's own words, or null.
  readonly reason: string | null;
}

export function renderStartedEnded(news: StartedEnded): string {
  const task =
    news.name === null ? 'A task that you started' : `The task "${news.name}", which you started,`;

  const end = renderEndedAs(news.state, 'finished and said nothing');

  return news.reason === null ? `${task} ${end}.` : `${task} ${end}: ${news.reason}`;
}
