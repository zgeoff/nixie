export interface PullRequestFacts {
  readonly base: string;
  readonly title: string;
}

// Reads the base branch and the title from the JSON of a pull_request event. A rerun of a job
// gets the event of the first run, so a title edited since then needs a new run, which the
// `edited` event starts.
export function parsePullRequestEvent(text: string): PullRequestFacts {
  const event: unknown = JSON.parse(text);
  const pullRequest = isRecord(event) ? event['pull_request'] : undefined;
  const base = isRecord(pullRequest) ? pullRequest['base'] : undefined;
  const title = isRecord(pullRequest) ? pullRequest['title'] : undefined;
  const ref = isRecord(base) ? base['ref'] : undefined;

  if (typeof title !== 'string' || typeof ref !== 'string') {
    throw new TypeError('the event holds no pull request with a title and a base branch');
  }

  return { base: ref, title };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}
