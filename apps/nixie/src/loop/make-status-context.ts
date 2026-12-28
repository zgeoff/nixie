import type { ContextQuery, ContextSource } from '@heynixie/agent';
import { formatMessageTime } from '@heynixie/agent';
import { match } from 'ts-pattern';

export interface StatusContextOptions {
  readonly nowMs: () => number;
  readonly ownerName: string;

  // The version of nixie that the lines name, or null to leave it out.
  readonly version: string | null;
}

// The status lines a transcript opens with: why it opened, when, on which nixie and on which model.
export function makeStatusContext(options: StatusContextOptions): ContextSource {
  return (query) => {
    const lines = query.opening === null ? [] : renderStatusLines(options, query.opening, query);

    return Promise.resolve(
      lines.map((text) => ({ title: 'Status', text, sources: [], isStatus: true })),
    );
  };
}

type Opening = NonNullable<ContextQuery['opening']>;

function renderStatusLines(
  options: StatusContextOptions,
  opening: Opening,
  query: Pick<ContextQuery, 'model' | 'zone'>,
): readonly string[] {
  // No later time says the year while it stays the same.
  const opened = formatMessageTime(options.nowMs(), query.zone, null);

  return [
    renderOpening(opening, options.ownerName),
    `Session started: ${opened}. Each message carries its own time.`,
    ...(options.version === null ? [] : [`nixie version: ${options.version}`]),
    ...(query.model === null ? [] : [`Model: ${query.model}`]),
  ];
}

const HISTORY = 'Earlier history is in the event log.';

// A transcript may be rebuilt in the middle of a turn, whose finished calls it no longer holds.
const LOST_CALLS =
  'so your earlier tool calls and their results are gone. Check again before you rely on one.';

function renderOpening(opening: Opening, ownerName: string): string {
  return match(opening)
    .with('first', () => `Start: a new session. ${HISTORY}`)
    .with('fresh', () => `Start: a new session, because ${ownerName} started afresh. ${HISTORY}`)
    .with('compaction', () => `You wrote the summary below before compaction. ${HISTORY}`)
    .with(
      'compaction-failed',
      () => `Your context was rebuilt automatically because you could not summarize it. ${HISTORY}`,
    )
    .with(
      'output-cap',
      () =>
        `Your context was rebuilt automatically because you reached the output limit before replying. ${HISTORY}`,
    )
    .with('forget', () => `Your context was rebuilt after a forget, ${LOST_CALLS} ${HISTORY}`)
    .with(
      'expiry',
      () => `Your context was rebuilt after something in it expired, ${LOST_CALLS} ${HISTORY}`,
    )
    .with('import', () => 'nixie moved to a new version and kept this thread.')
    .with(
      'overflow',
      () =>
        `Your context was rebuilt because the last request overflowed the model's window, so it holds no tool result of this turn. ${HISTORY}`,
    )
    .with('definitions', () => `Your context was rebuilt, ${LOST_CALLS} ${HISTORY}`)
    .with('model', () => `Your context was rebuilt. ${HISTORY}`)
    .exhaustive();
}
