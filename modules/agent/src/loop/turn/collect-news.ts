import type { PastHold } from '@heynixie/kernel';
import { renderAgentChange } from '../render/render-agent-change.ts';
import type { NewsItem } from '../render/render-news.ts';
import { renderRestart } from '../render/render-restart.ts';
import { renderRestore } from '../render/render-restore.ts';
import { renderToolChange } from '../render/render-tool-change.ts';
import { formatHold } from '../time/format-hold.ts';
import { collectHeldSpans } from './collect-held-spans.ts';
import type { Restore } from './pick-restore.ts';
import type { ToldLists } from './read-told-lists.ts';
import type { OtherAgent, Outage, ProcessStart, ThreadStep, UnreadMessage } from './types.ts';

// What the thread's model was told the last time it was told anything.
export interface ToldNews {
  readonly version: string;

  // The fingerprint of the persona then, or null when none was kept.
  readonly persona: string | null;
  readonly outageToMs: number | null;
  readonly restoredCopyID: string | null;
}

export interface NewsFacts extends Pick<ThreadStep, 'isLasting'> {
  readonly told: ToldNews | null;
  readonly start: ProcessStart;

  // The fingerprint of the persona now, or null for a thread that names none.
  readonly persona: string | null;

  // The names of the tools the thread is offered now, whether or not they are loaded.
  readonly tools: readonly string[];

  // The other agents of the thread now, or null for a thread whose feature names none.
  readonly otherAgents: readonly OtherAgent[] | null;

  // The tools and agents the model last heard of, or null when it never did.
  readonly toldLists: ToldLists | null;
  readonly nowMs: number;

  // The messages that tell of something outside the thread.
  readonly events: readonly UnreadMessage[];

  // The holds that kept something from the thread, and were lifted since it was last told.
  readonly holds: readonly PastHold[];

  // The newest restore since the thread began, or null when there was none.
  readonly restore: Restore | null;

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

  // The newest copy the model was told of a restore from, or null before any.
  readonly restoredCopyID: string | null;
}

// What happened outside the conversation since the model last heard, oldest first, after any
// restore.
export function collectNews(facts: NewsFacts): CollectedNews {
  const outage = pickOutage(facts);
  const spans = collectHeldSpans({ ...facts, outage });
  const restart = facts.isLasting ? collectRestart(facts) : [];

  const items: NewsItem[] = [
    ...spans.map((span) => ({
      atMs: span.toMs,
      text: formatHold(span.fromMs, span.toMs, facts.timeZone),
      isLiveOnly: true,
    })),
    ...facts.events.flatMap((event) =>
      event.text === null ? [] : [{ atMs: event.atMs, text: event.text, isLiveOnly: false }],
    ),
    ...(facts.isLasting ? collectRetries(facts) : []),
    ...(restart.length === 0 ? collectToolChange(facts) : restart),
    ...collectAgentChange(facts),
  ];

  return {
    // A restore leads the rest, so a long list never leaves it out.
    items: [...collectRestore(facts), ...items.toSorted((left, right) => left.atMs - right.atMs)],
    outageToMs: outage?.toMs ?? facts.told?.outageToMs ?? null,
    restoredCopyID: facts.restore?.copyID ?? facts.told?.restoredCopyID ?? null,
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
    previousTools: facts.toldLists?.tools ?? facts.tools,
    tools: facts.tools,
    isPersonaUpdated:
      told.persona !== null && facts.persona !== null && told.persona !== facts.persona,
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

// The tools that came and went. A rebuilt transcript opens with the list of now, so it repeats none of
// this. The line of a restart on another version says it instead.
function collectToolChange(facts: NewsFacts): readonly NewsItem[] {
  const told = facts.toldLists?.tools ?? null;
  const text = told === null ? null : renderToolChange(told, facts.tools);

  return text === null ? [] : [{ atMs: facts.nowMs, text, isLiveOnly: true }];
}

// The other agents that joined, left or were renamed. A rebuilt transcript opens with those of now, so
// it repeats none of this.
function collectAgentChange(facts: NewsFacts): readonly NewsItem[] {
  const told = facts.toldLists?.otherAgents ?? null;
  const now = facts.otherAgents;
  const text = told === null || now === null ? null : renderAgentChange(told, now);

  return text === null ? [] : [{ atMs: facts.nowMs, text, isLiveOnly: true }];
}

function collectRestore(facts: NewsFacts): readonly NewsItem[] {
  const restore = facts.restore;

  if (restore === null || facts.told?.restoredCopyID === restore.copyID) {
    return [];
  }

  return [
    {
      atMs: restore.atMs,
      text: renderRestore(restore.takenAtMs, facts.timeZone),
      isLiveOnly: false,
    },
  ];
}
