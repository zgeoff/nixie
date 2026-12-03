import { formatIdleTime } from './format-idle-time';

export function buildIdleNote(idleMs: number): string {
  return ` The browser sleeps after ${formatIdleTime(idleMs)} idle and closes every tab, though it keeps its sign-ins, so open the page again then.`;
}
