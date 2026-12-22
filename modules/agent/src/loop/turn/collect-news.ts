import type { NewsItem } from '../render/render-news.ts';
import { renderRestart } from '../render/render-restart.ts';
import { formatHold } from '../time/format-hold.ts';
import type { ProcessStart, UnreadMessage } from './types.ts';

// What the thread's model was told the last time it was told anything.
export interface ToldNews {
  readonly version: string;
  readonly persona: string;
  readonly tools: readonly string[];
  readonly outageToMs: number | null;
}

export interface NewsFacts {
  readonly told: ToldNews | null;
  readonly start: ProcessStart;
  readonly persona: string;
  readonly tools: readonly string[];
  readonly messages: readonly UnreadMessage[];

  // When the turn took each message it already holds, none for a new turn.
  readonly takenAtMs: readonly number[];

  // Each failed request a retry followed, with what the model may read of why.
  readonly retried: readonly { readonly atMs: number; readonly detail: string | null }[];
  readonly timeZone: string;
}

// What happened outside the conversation since the model last heard, oldest first, in v1's words.
export function collectNews(facts: NewsFacts): readonly NewsItem[] {
  const items = [...collectOutage(facts), ...collectRestart(facts), ...collectRetries(facts)];

  return items.toSorted((left, right) => left.atMs - right.atMs);
}

// An outage counts only when a message that wakes the thread was due before it ended, or when the
// turn already held one.
function collectOutage(facts: NewsFacts): readonly NewsItem[] {
  const outage = facts.start.outage;

  if (outage === null || facts.told?.outageToMs === outage.toMs) {
    return [];
  }

  const dueAtMs = facts.messages.flatMap((message) =>
    message.wakesAtMs === null ? [] : [message.wakesAtMs],
  );

  const isHeldUp = [...dueAtMs, ...facts.takenAtMs].some((atMs) => atMs < outage.toMs);
  const text = formatHold(outage.fromMs, outage.toMs, facts.timeZone);

  return isHeldUp ? [{ atMs: outage.toMs, text, isLiveOnly: true }] : [];
}

function collectRestart(facts: NewsFacts): readonly NewsItem[] {
  const told = facts.told;

  if (told === null || told.version === facts.start.version) {
    return [];
  }

  const text = renderRestart({
    version: facts.start.version,
    previousVersion: told.version,
    previousTools: told.tools,
    tools: facts.tools,
    isPersonaUpdated: told.persona !== facts.persona,
  });

  return [{ atMs: facts.start.atMs, text, isLiveOnly: false }];
}

function collectRetries(facts: NewsFacts): readonly NewsItem[] {
  return facts.retried.map((failure) => ({
    atMs: failure.atMs,
    text:
      failure.detail === null
        ? 'One of your turns failed and was retried.'
        : `One of your turns failed and was retried: "${failure.detail}".`,
    isLiveOnly: false,
  }));
}
