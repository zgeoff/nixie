import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';

// Read coordinates from the closed legacy store. Keep sealed payloads and key material in SQLite.
export function readThreadUpgradeInventory(dataPath: string) {
  const events = readTableRows(dataPath, 'events_log');
  const questions = readTableRows(dataPath, 'kernel_questions');
  const sends = readTableRows(dataPath, 'kernel_sends');

  const actionIDs = new Set([...questions, ...sends].map((row) => row['action_id']));

  return {
    eventHead: pickFields(events.slice(-1), ['seq', 'event_id', 'at_ms']),
    eventCounts: Object.fromEntries(
      Object.entries(Object.groupBy(events, (row) => String(row['kind'])))
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([kind, rows]) => [kind, rows?.length]),
    ),
    erasedEvents: pickFields(
      events.filter((row) => row['erased'] === 1),
      ['event_id', 'kind', 'subject_type', 'subject_id', 'erased_why'],
    ),
    actors: readCoordinates(dataPath, 'kernel_actors', ['role', 'actor_id']),
    tasks: readCoordinates(dataPath, 'tasks_tasks', [
      'task_id',
      'thread_id',
      'state',
      'is_ongoing',
      'definition_event_id',
      'started_by',
    ]),
    runs: readCoordinates(dataPath, 'tasks_runs', [
      'run_id',
      'task_id',
      'thread_id',
      'state',
      'definition_event_id',
      'used_turns',
      'used_dollars',
      'failure_event_id',
      'due_at_ms',
      'is_transcript_erased',
    ]),
    unfinishedForgets: readTableRows(dataPath, 'tasks_transcript_cleanup'),
    taskWaits: readTableRows(dataPath, 'tasks_waits'),
    waits: readCoordinates(dataPath, 'threads_waits', [
      'wait_id',
      'event_id',
      'kind',
      'thread_id',
      'trigger_name',
      'last_wake_at_ms',
    ]),
    timers: readCoordinates(dataPath, 'timers_timers', [
      'key',
      'topic',
      'set_event_id',
      'due_at_ms',
      'state',
    ]),
    repeats: readCoordinates(dataPath, 'timers_repeats', [
      'key',
      'topic',
      'set_event_id',
      'handled_key',
      'slot_ms',
      'zone',
    ]),
    reminders: readCoordinates(dataPath, 'reminders_items', [
      'reminder_id',
      'content_event_id',
      'state',
    ]),
    threads: readCoordinates(dataPath, 'threads_threads', [
      'thread_id',
      'kind',
      'run_id',
      'state',
      'operations',
      'only_uses',
    ]),
    messages: readCoordinates(dataPath, 'threads_messages', [
      'message_id',
      'seq',
      'thread_id',
      'event_id',
      'sender',
      'is_forgotten',
      'from_action_id',
    ]),
    files: readCoordinates(dataPath, 'files_files', ['file_id', 'event_id', 'state', 'thread_id']),
    rules: readCoordinates(dataPath, 'rules_rule_items', [
      'item_id',
      'event_id',
      'version',
      'is_retired',
    ]),
    prompts: readCoordinates(dataPath, 'instructions_prompt_versions', [
      'item_id',
      'version',
      'event_id',
      'actor_id',
      'is_erased',
    ]),
    modelSettings: readTableRows(dataPath, 'models_settings_values'),
    taskSettings: readTableRows(dataPath, 'tasks_settings_values'),
    modelRequests: pickFields(
      events.filter((row) => row['kind'] === 'agent.request-started'),
      ['event_id', 'seq', 'subject_id', 'actor_id'],
    ),
    actions: pickFields(
      readTableRows(dataPath, 'kernel_actions').filter(
        (row) => actionIDs.has(row['action_id']) || typeof row['once_key'] === 'string',
      ),
      [
        'action_id',
        'actor_id',
        'cause',
        'operation',
        'state',
        'once_key',
        'input_digest',
        'input_event_id',
        'reach_event_id',
        'settled_event_id',
      ],
    ),
    questions: pickFields(questions, [
      'question_id',
      'action_id',
      'send_id',
      'state',
      'reason',
      'choice',
      'raised_event_id',
    ]),
    sends: pickFields(sends, ['send_id', 'action_id', 'state', 'attempts', 'committed_event_id']),
    scripts: readCoordinates(dataPath, 'scripts_scripts', [
      'script_id',
      'action_id',
      'starter_id',
      'state',
      'started_event_id',
    ]),
    scriptSteps: readTableRows(dataPath, 'scripts_heard'),
  };
}

function pickFields(rows: readonly Record<string, unknown>[], fields: readonly string[]) {
  return rows.map((row) =>
    Object.fromEntries(
      fields.map((field) => {
        invariant(Object.hasOwn(row, field), `the legacy row has no ${field} column`);

        return [field, row[field]];
      }),
    ),
  );
}

function readCoordinates(dataPath: string, table: string, fields: readonly string[]) {
  return pickFields(readTableRows(dataPath, table), fields);
}
