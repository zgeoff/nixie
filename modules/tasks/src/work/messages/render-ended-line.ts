import { renderEndedAs } from './ended-as.ts';
import type { StartedEnded } from './render-started-ended.ts';

// The same news as the starter reads, for the page of the starter, where you reads as the user.
export function renderEndedLine(news: StartedEnded): string {
  const task = news.name === null ? 'A task that this one started' : `The task "${news.name}"`;
  const end = renderEndedAs(news.state, 'finished and said nothing');

  return news.reason === null ? `${task} ${end}.` : `${task} ${end}: ${news.reason}`;
}
