import invariant from 'tiny-invariant';
import type {
  HistoryAuthor,
  HistoryEntry,
  HistoryIdentity,
  HistoryImport,
  LegacyHistory,
  LegacyTask,
  UpgradeHistoryPorts,
} from './types.ts';

interface TaskHistory {
  readonly task: LegacyTask;
  readonly history: LegacyHistory;
  readonly identity: HistoryIdentity;
  readonly opensEventDestination: boolean;
  readonly pickPosition: UpgradeHistoryPorts['pickPosition'];
}

export function collectHistoryImports(input: TaskHistory): HistoryImport[] {
  const task = input.task;
  const history = input.history;
  const identity = input.identity;

  const failures = new Map<string, HistoryEntry[]>();

  for (const run of task.runs) {
    if (run.failureEventID === null || run.failure === null) {
      continue;
    }

    const position = input.pickPosition(run.failureEventID);

    invariant(position !== null, 'repair the recorded failure positions before converting history');

    const entries = failures.get(run.inboxID) ?? [];

    entries.push({
      eventID: run.failureEventID,
      ...position,
      field: 'text',
      author: { kind: 'feature', feature: 'tasks' },
      originInboxID: null,
    });

    failures.set(run.inboxID, entries);
  }

  const readable = task.words !== null;

  const needsNew =
    readable &&
    (input.opensEventDestination ||
      history.inboxIDs.length === 0 ||
      (task.continuingInboxID === null && history.kept.length > 0));

  const destination =
    task.continuingInboxID !== null && history.inboxIDs.includes(task.continuingInboxID)
      ? task.continuingInboxID
      : history.inboxIDs.at(-1);

  const kept = history.kept.map((item): HistoryEntry => ({
    eventID: item.row.event_id,
    seq: item.row.seq,
    atMs: item.row.at_ms,
    field: 'text',
    author: pickAuthor(identity, item.row.actor_id),
    originInboxID: item.row.from_thread_id,
  }));

  const imports = history.inboxIDs.map((inboxID): HistoryImport => {
    const previous =
      inboxID === task.continuingInboxID
        ? undefined
        : task.runs.findLast((run) => run.inboxID === inboxID);

    return {
      sourceKey: `legacy-inbox/${inboxID}`,
      titleEventID: previous?.definitionEventID ?? task.definitionEventID,
      agentID: identity.agentID,
      model: previous === undefined ? task.model : previous.model,
      originalInboxID: inboxID,
      entries: [
        ...(failures.get(inboxID) ?? []),
        ...(!needsNew && inboxID === destination ? kept : []),
      ],
    };
  });

  if (needsNew) {
    const position =
      task.briefPosition ??
      (task.createdSeq === null ? null : { seq: task.createdSeq, atMs: task.createdAtMs });

    const brief: HistoryEntry[] =
      position === null
        ? []
        : [
            {
              eventID: task.definitionEventID,
              ...position,
              field: 'brief',
              author: pickAuthor(identity, task.authorActorID),
              originInboxID: null,
            },
          ];

    imports.push({
      sourceKey: `legacy-record/${task.id}`,
      titleEventID: task.definitionEventID,
      agentID: identity.agentID,
      model: task.model,
      originalInboxID: null,
      entries: [...brief, ...kept],
    });
  }

  return imports;
}

function pickAuthor(identity: HistoryIdentity, actorID: string | null): HistoryAuthor {
  if (actorID === identity.userID) {
    return { kind: 'user' };
  }

  return actorID === identity.actorID
    ? { kind: 'agent', agentID: identity.agentID }
    : { kind: 'feature', feature: 'tasks' };
}
