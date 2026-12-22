import type { ContextQuery, ContextSource } from '@heynixie/agent';
import { formatMessageTime } from '@heynixie/agent';
import { match } from 'ts-pattern';

export interface StatusContextOptions {
  readonly zone: () => string;
  readonly nowMs: () => number;
  readonly ownerName: string;

  // The version of nixie that the lines name, or null to leave it out.
  readonly version: string | null;
}

// The status lines a transcript opens with: why it opened, when, on which nixie and on which model.
export function makeStatusContext(options: StatusContextOptions): ContextSource {
  return (query) => {
    const lines =
      query.opening === null ? [] : renderStatusLines(options, query.opening, query.model);

    return Promise.resolve(
      lines.map((text) => ({ title: 'Status', text, sources: [], isStatus: true })),
    );
  };
}

type Opening = NonNullable<ContextQuery['opening']>;

function renderStatusLines(
  options: StatusContextOptions,
  opening: Opening,
  model: string | null,
): readonly string[] {
  const nowMs = options.nowMs();
  const opened = formatMessageTime(nowMs, options.zone(), nowMs);

  return [
    renderOpening(opening, options.ownerName),
    `Session started: ${opened}. Each message carries its own time.`,
    ...(options.version === null ? [] : [`nixie version: ${options.version}`]),
    ...(model === null ? [] : [`Model: ${model}`]),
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
    .with('forget', () => `Your context was rebuilt after a forget, ${LOST_CALLS} ${HISTORY}`)
    .with(
      'expiry',
      () => `nixie cleared your transcript after something in it expired, ${LOST_CALLS}`,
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
