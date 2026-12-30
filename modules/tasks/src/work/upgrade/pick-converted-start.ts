import type { JsonValue } from '@heynixie/kernel';

interface StartSource {
  readonly task: {
    readonly state: string;
    readonly endingEventID: string | null;
    readonly continuingInboxID: string | null;
    readonly words: { readonly name: string; readonly brief: string } | null;
    readonly setByActorID: string | null;
    readonly authorActorID: string | null;
  };
  readonly wait: {
    readonly id: string;
    readonly on: string;
    readonly mode: 'at' | 'repeat' | 'event';
    readonly match: JsonValue | undefined;
    readonly broken: string | null;
  } | null;
  readonly originalAgentID: string | null;
  readonly userActorID: string;
  readonly originalAgentActorID: string | null;
}

type SavedTiming =
  | { readonly kind: 'at'; readonly at: number }
  | { readonly kind: 'repeat'; readonly schedule: unknown };

// The caller gives this function the standing wait, selected by its original owner and key.
// A prospective inbox with no ID is allocated once by the ordinary thread migration writer.
export function pickConvertedStart<Timing extends SavedTiming>(
  source: StartSource,
  timing: Timing | null,
) {
  const task = source.task;
  const wait = source.wait;

  if (task.state !== 'open' || task.endingEventID !== null || wait === null) {
    return { kind: 'none' } as const;
  }

  const waitID = wait.id;

  if (wait.match === undefined) {
    return { kind: 'held', waitID, reason: 'unreadable-wait' } as const;
  }

  if (task.words === null) {
    return { kind: 'held', waitID, reason: 'unreadable-brief' } as const;
  }

  if (wait.broken !== null) {
    return { kind: 'held', waitID, reason: wait.broken } as const;
  }

  const inboxID = task.continuingInboxID;

  if (wait.mode !== 'event' && inboxID !== null) {
    if (timing?.kind !== wait.mode) {
      return { kind: 'held', waitID, reason: 'unavailable-time' } as const;
    }

    return {
      kind: 'reminder',
      waitID,
      inboxID,
      name: task.words.name,
      note: task.words.brief,
      timing,
    } as const;
  }

  const agentID = source.originalAgentID;

  if (agentID === null || source.originalAgentActorID === null) {
    return { kind: 'held', waitID, reason: 'unknown-agent' } as const;
  }

  if (wait.mode === 'event') {
    return {
      kind: 'trigger',
      waitID,
      inboxID,
      agentID,
      on: wait.on,
      match: wait.match,
    } as const;
  }

  if (timing?.kind !== wait.mode) {
    return { kind: 'held', waitID, reason: 'unavailable-time' } as const;
  }

  const author = pickAuthor(source, task.authorActorID);
  const setBy = pickAuthor(source, task.setByActorID);

  if (author === null || setBy === null) {
    return { kind: 'held', waitID, reason: 'unknown-author' } as const;
  }

  return {
    kind: 'schedule',
    waitID,
    agentID,
    message: task.words.brief,
    timing,
    author,
    setBy,
  } as const;
}

type Author = { readonly kind: 'user' } | { readonly kind: 'agent'; readonly agentID: string };

function pickAuthor(source: StartSource, actorID: string | null): Author | null {
  if (actorID === source.userActorID) {
    return { kind: 'user' };
  }

  if (
    actorID !== null &&
    actorID === source.originalAgentActorID &&
    source.originalAgentID !== null
  ) {
    return { kind: 'agent', agentID: source.originalAgentID };
  }

  return null;
}
