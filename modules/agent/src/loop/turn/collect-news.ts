import type { PastHold } from '@heynixie/kernel';
import type { NewsItem } from '../render/render-news.ts';
import { renderRestart } from '../render/render-restart.ts';
import { formatHold } from '../time/format-hold.ts';
import { collectHeldSpans } from './collect-held-spans.ts';
import type { Outage, ProcessStart, ThreadStep, UnreadMessage } from './types.ts';

// What the thread's model was told the last time it was told anything.
export interface ToldNews {
  readonly version: string;
  readonly persona: string;
  readonly tools: readonly string[];
  readonly outageToMs: number | null;
}

export interface NewsFacts extends Pick<ThreadStep, 'isLasting' | 'runsWhileHeld'> {
  readonly told: ToldNews | null;
  readonly start: ProcessStart;
  readonly persona: string;
  readonly tools: readonly string[];

  // The messages that tell of something outside the thread.
  readonly events: readonly UnreadMessage[];

  // The holds on the thread's work that were lifted while something waited for it.
  readonly holds: readonly PastHold[];

  // When what the turn answers was due, the earliest first, or empty when nothing woke it.
  readonly dueAtMs: readonly number[];

  // Each failed request a retry followed, with what the model may read of why.
  readonly retried: readonly { readonly atMs: number; readonly detail: string | null }[];
  readonly timeZone: string;
}

export interface CollectedNews {
  readonly items: readonly NewsItem[];

  // When the newest outage the model was told of ended, or null before any.
  readonly outageToMs: number | null;
}

// What happened outside the conversation since the model last heard, oldest first, in v1's words.
export function collectNews(facts: NewsFacts): CollectedNews {
  const outage = pickOutage(facts);
  const spans = collectHeldSpans({ ...facts, outage });

  const items: NewsItem[] = [
    ...spans.map((span) => ({
      atMs: span.toMs,
      text: formatHold(span.fromMs, span.toMs, facts.timeZone),
      isLiveOnly: true,
    })),
    ...facts.events.flatMap((event) =>
      event.text === null
        ? []
        : [{ atMs: event.atMs, text: event.text, isLiveOnly: false, source: event.source }],
    ),
    ...(facts.isLasting ? [...collectRestart(facts), ...collectRetries(facts)] : []),
  ];

  return {
    items: items.toSorted((left, right) => left.atMs - right.atMs),
    outageToMs: outage?.toMs ?? facts.told?.outageToMs ?? null,
  };
}

// An outage counts once, and only when something the turn answers was due before it ended.
function pickOutage(facts: NewsFacts): Outage | null {
  const outage = facts.start.outage;

  if (outage === null || facts.told?.outageToMs === outage.toMs) {
    return null;
  }

  return facts.dueAtMs.some((atMs) => atMs < outage.toMs) ? outage : null;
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
