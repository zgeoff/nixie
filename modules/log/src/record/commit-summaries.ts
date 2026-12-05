import type { CommitSummary } from '../types';

// The summary of the commit that each event of the commit bus stands for. An event that the log
// did not dispatch, such as a test's, has none.
const summaryByEvent = new WeakMap<Event, CommitSummary>();

export const commitSummaries = {
  createEvent: (type: string, summary: CommitSummary): Event => {
    const event = new Event(type);

    summaryByEvent.set(event, summary);

    return event;
  },
  findSummary: (event: Event): CommitSummary | null => summaryByEvent.get(event) ?? null,
};
