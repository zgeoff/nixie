import type { CancelFact, FireFact, ReminderRecords, SetFact, V1Record } from '../types.ts';

// Reads the plain payloads of the reminder and trigger records, oldest first. A payload that does not
// hold the fields v1 wrote is a problem, never a guess.
export function parseReminderRecords(records: readonly V1Record[]): ReminderRecords {
  const sets = new Map<string, SetFact[]>();
  const changes = new Map<string, SetFact[]>();
  const latest = new Map<string, SetFact>();
  const cancels = new Map<string, CancelFact[]>();
  const deferrals = new Map<string, number[]>();

  const fires: FireFact[] = [];
  const skips: FireFact[] = [];
  const problems: string[] = [];
  const ordered = records.toSorted((left, right) => left.sequence - right.sequence);

  for (const record of ordered) {
    const payload = parsePayload(record.payload);

    if (payload === null) {
      problems.push(`record ${record.sequence} (${record.kind}) holds no JSON object`);
      continue;
    }

    if (record.kind === 'reminder.set' || record.kind === 'reminder.updated') {
      const fact = buildSetFact(record, payload);

      if (fact === null) {
        problems.push(`record ${record.sequence} (${record.kind}) lacks its reminder fields`);
        continue;
      }

      if (record.kind === 'reminder.set') {
        sets.set(fact.reminderID, [...(sets.get(fact.reminderID) ?? []), fact]);
      }

      changes.set(fact.reminderID, [...(changes.get(fact.reminderID) ?? []), fact]);
      latest.set(fact.reminderID, fact);
      continue;
    }

    if (record.kind === 'reminder.cancelled') {
      const reminderID = payload['reminderID'];

      if (typeof reminderID !== 'string') {
        problems.push(`record ${record.sequence} (${record.kind}) lacks its reminder ID`);
        continue;
      }

      const cancel = {
        sequence: record.sequence,
        atMs: record.recorded_at,
        reminderID,
      };

      cancels.set(reminderID, [...(cancels.get(reminderID) ?? []), cancel]);
      continue;
    }

    if (record.kind === 'trigger.deferred') {
      const definitionID = payload['definitionID'];

      if (typeof definitionID !== 'string') {
        problems.push(`record ${record.sequence} (${record.kind}) lacks its trigger fields`);
        continue;
      }

      deferrals.set(definitionID, [...(deferrals.get(definitionID) ?? []), record.sequence]);
      continue;
    }

    if (record.kind === 'trigger.fired' || record.kind === 'trigger.skipped') {
      const fact = buildFireFact(record, payload);

      if (fact === null) {
        problems.push(`record ${record.sequence} (${record.kind}) lacks its trigger fields`);
        continue;
      }

      (record.kind === 'trigger.fired' ? fires : skips).push(fact);
    }
  }

  return { sets, changes, latest, cancels, deferrals, fires, skips, problems };
}

type JsonObject = Readonly<Record<string, unknown>>;

function parsePayload(text: string): JsonObject | null {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  return isJsonObject(parsed) ? parsed : null;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildSetFact(record: V1Record, payload: JsonObject): SetFact | null {
  const reminderID = payload['reminderID'];
  const hash = payload['hash'];
  const trigger = payload['trigger'];

  if (typeof reminderID !== 'string' || typeof hash !== 'string' || !isJsonObject(trigger)) {
    return null;
  }

  return {
    sequence: record.sequence,
    atMs: record.recorded_at,
    reminderID,
    hash,
    trigger: toCanonicalJSON(trigger),
  };
}

// v1 stores a trigger as JSON with sorted keys, so the record's trigger compares equal to the row's,
// and hashes a version as the same canonical JSON.
export function toCanonicalJSON(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => toCanonicalJSON(item)).join(',')}]`;
  }

  if (isJsonObject(value)) {
    const entries = Object.entries(value)
      .toSorted(([left], [right]) => (left < right ? -1 : 1))
      .map(([key, item]) => `${JSON.stringify(key)}:${toCanonicalJSON(item ?? null)}`);

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}

// A trigger.fired keeps its fire time in firedAt and its slot in scheduledFor; a trigger.skipped keeps
// its time in recordedAt and its slots in a scheduledFor list.
function buildFireFact(record: V1Record, payload: JsonObject): FireFact | null {
  const isFired = record.kind === 'trigger.fired';
  const definitionID = payload['definitionID'];
  const definitionHash = isFired ? payload['definitionHash'] : null;
  const source = payload['source'];
  const dedupeKey = payload['dedupeKey'];
  const slots = payload['scheduledFor'];
  const scheduledFor = isFired ? [slots] : slots;
  const at = isFired ? payload['firedAt'] : payload['recordedAt'];
  const atMs = typeof at === 'string' ? Date.parse(at) : Number.NaN;

  if (
    typeof definitionID !== 'string' ||
    (isFired && typeof definitionHash !== 'string') ||
    typeof source !== 'string' ||
    typeof dedupeKey !== 'string' ||
    !Array.isArray(scheduledFor) ||
    !scheduledFor.every((slot) => typeof slot === 'string') ||
    Number.isNaN(atMs)
  ) {
    return null;
  }

  return {
    sequence: record.sequence,
    definitionID,
    definitionHash: typeof definitionHash === 'string' ? definitionHash : null,
    source,
    dedupeKey,
    scheduledFor: scheduledFor.filter((slot) => typeof slot === 'string'),
    atMs,
  };
}
