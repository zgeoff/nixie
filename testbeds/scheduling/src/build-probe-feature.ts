import { operation } from '@heynixie/core';
import type { Feature, JsonObject, Operation, Parsed, SqlRow } from '@heynixie/core';
import { timers } from '@heynixie/scheduling';
import type { CancelTimer, SetTimer, TimerDraft } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';

// The timer as scheduling's table holds it, read the way an importer's check reads it.
interface ProbeTimer {
  readonly topic: string;
  readonly dueAtMs: number;
  readonly nextTryAtMs: number;
  readonly attempts: number;
  readonly state: string;
}

interface ProbeDelivery {
  readonly key: string;
  readonly attempt: number;
  readonly dueAtMs: number;
  readonly payload: string;
}

export interface ProbeOperations {
  readonly 'probe.arm': Operation<TimerDraft, SetTimer>;
  readonly 'probe.arm-many': Operation<{ readonly timers: readonly TimerDraft[] }, SetTimer[]>;
  readonly 'probe.cancel': Operation<{ readonly key: string }, CancelTimer>;
  readonly 'probe.erase': Operation<{ readonly key: string }, number>;
  readonly 'probe.erase-event': Operation<{ readonly eventID: string }, number>;
  readonly 'probe.timer': Operation<{ readonly key: string }, ProbeTimer | null>;
  readonly 'probe.deliveries': Operation<Readonly<Record<string, never>>, ProbeDelivery[]>;
}

// A stand-in recipient for scheduling's tests: it arms timers through the public port, and its due
// handler writes a row of its own, so a test sees what a delivery committed and what rolled back.
export function buildProbeFeature(): Feature<ProbeOperations> {
  return {
    name: 'probe',
    schema: {
      owner: 'probe',
      revisions: [
        {
          name: '0001-deliveries',
          statements: [
            'CREATE TABLE probe_deliveries (seq INTEGER PRIMARY KEY, key TEXT NOT NULL, attempt INTEGER NOT NULL, due_at_ms INTEGER NOT NULL, payload TEXT NOT NULL) STRICT',
          ],
        },
      ],
    },
    projections: [
      {
        owner: 'probe',
        name: 'deliveries',
        version: '1',
        kinds: ['probe.delivered'],
        reset: (sql) => {
          sql.run('DELETE FROM probe_deliveries');
        },
        apply: (sql, event) => {
          const key = event.data['key'];
          const attempt = event.data['attempt'];
          const dueAtMs = event.data['dueAtMs'];

          invariant(
            typeof key === 'string' && typeof attempt === 'number' && typeof dueAtMs === 'number',
          );

          sql.run(
            'INSERT INTO probe_deliveries (key, attempt, due_at_ms, payload) VALUES (?, ?, ?, ?)',
            key,
            attempt,
            dueAtMs,
            JSON.stringify(event.data['payload']),
          );
        },
        forget: (sql, event) => {
          sql.run('DELETE FROM probe_deliveries WHERE key = ?', event.subject.id);
        },
      },
    ],
    operations: {
      'probe.arm': operation({ parse: parseTimerDraft, run: (tx, input) => timers.at(tx, input) }),
      'probe.arm-many': operation({
        parse: parseTimerDrafts,
        run: (tx, input) => input.timers.map((timer) => timers.at(tx, timer)),
      }),
      'probe.cancel': operation({
        parse: parseKey,
        run: (tx, input) => timers.cancel(tx, input.key),
      }),
      'probe.erase': operation({
        parse: parseKey,
        run: (tx, input) =>
          tx.erase({ subject: { type: 'timer', id: input.key } }).erasedEventIDs.length,
      }),
      'probe.erase-event': operation({
        parse: parseEventID,
        run: (tx, input) => tx.erase({ eventID: input.eventID }).erasedEventIDs.length,
      }),
      'probe.timer': operation({
        parse: parseKey,
        run: (tx, input) => {
          const row = tx.get(
            'SELECT topic, due_at_ms, next_try_at_ms, attempts, state FROM scheduling_timers WHERE key = ?',
            input.key,
          );

          return row === undefined ? null : parseProbeTimer(row);
        },
      }),
      'probe.deliveries': operation({
        parse: () => ({ kind: 'valid', input: {} }),
        run: (tx) =>
          tx
            .all('SELECT key, attempt, due_at_ms, payload FROM probe_deliveries ORDER BY seq')
            .map((row) => parseProbeDelivery(row)),
      }),
    },
  };
}

function parseTimerDraft(input: unknown): Parsed<TimerDraft> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('key' in input) ||
    typeof input.key !== 'string' ||
    !('topic' in input) ||
    typeof input.topic !== 'string' ||
    !('dueAtMs' in input) ||
    typeof input.dueAtMs !== 'number' ||
    !('payload' in input) ||
    !isJsonObject(input.payload)
  ) {
    return { kind: 'invalid', issue: 'send { key, topic, dueAtMs, payload }' };
  }

  return {
    kind: 'valid',
    input: { key: input.key, topic: input.topic, dueAtMs: input.dueAtMs, payload: input.payload },
  };
}

// Core hands parse a frozen copy of plain JSON, so an object here holds only JSON values.
function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTimerDrafts(input: unknown): Parsed<{ readonly timers: readonly TimerDraft[] }> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('timers' in input) ||
    !Array.isArray(input.timers)
  ) {
    return { kind: 'invalid', issue: 'send { timers: [{ key, topic, dueAtMs, payload }] }' };
  }

  const drafts: TimerDraft[] = [];

  for (const timer of input.timers) {
    const parsed = parseTimerDraft(timer);

    if (parsed.kind === 'invalid') {
      return parsed;
    }

    drafts.push(parsed.input);
  }

  return { kind: 'valid', input: { timers: drafts } };
}

function parseKey(input: unknown): Parsed<{ readonly key: string }> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('key' in input) ||
    typeof input.key !== 'string'
  ) {
    return { kind: 'invalid', issue: 'send { key }' };
  }

  return { kind: 'valid', input: { key: input.key } };
}

function parseEventID(input: unknown): Parsed<{ readonly eventID: string }> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('eventID' in input) ||
    typeof input.eventID !== 'string'
  ) {
    return { kind: 'invalid', issue: 'send { eventID }' };
  }

  return { kind: 'valid', input: { eventID: input.eventID } };
}

function parseProbeTimer(row: SqlRow): ProbeTimer {
  const topic = row['topic'];
  const dueAtMs = row['due_at_ms'];
  const nextTryAtMs = row['next_try_at_ms'];
  const attempts = row['attempts'];
  const state = row['state'];

  invariant(
    typeof topic === 'string' && typeof state === 'string',
    'a timer row has no text topic or state',
  );

  invariant(
    typeof dueAtMs === 'number' && typeof nextTryAtMs === 'number',
    'a timer row has no number times',
  );

  invariant(typeof attempts === 'number', 'a timer row has no number attempts');

  return { topic, dueAtMs, nextTryAtMs, attempts, state };
}

function parseProbeDelivery(row: SqlRow): ProbeDelivery {
  const key = row['key'];
  const attempt = row['attempt'];
  const dueAtMs = row['due_at_ms'];
  const payload = row['payload'];

  invariant(
    typeof key === 'string' && typeof payload === 'string',
    'a delivery row has no text key or payload',
  );

  invariant(
    typeof attempt === 'number' && typeof dueAtMs === 'number',
    'a delivery row has no number fields',
  );

  return { key, attempt, dueAtMs, payload };
}
