import { buildV1Record } from '@heynixie/v1-import/test-utils';

export function buildIdleTask() {
  const thread = 'pondwatch1';

  const buildRecord = (sequence: number, kind: string, payload: object) =>
    buildV1Record({
      sequence,
      kind,
      thread,
      payload: JSON.stringify({ taskID: thread, ...payload }),
    });

  return {
    records: [
      buildRecord(1903, 'task.run_opened', { runID: 'watch' }),
      buildRecord(1904, 'task.step_committed', {
        nextState: 'waiting',
        readCursor: 1902,
        timers: [],
        sessionBoundary: null,
      }),
    ],
    sealed: [
      {
        record: buildRecord(1900, 'task.created', {
          startedBy: 'conversation',
          disposable: false,
          options: { report: 'none' },
        }),
        keyID: 'beef4444-0000-4000-8000-000000000900',
        content: '{"name":"Pond","brief":"Watch the pond."}',
      },
      {
        record: buildRecord(1901, 'task.run_ended', { cause: 'reported' }),
        keyID: 'beef4444-0000-4000-8000-000000000901',
        content: '{"body":"The water is clear."}',
      },
      {
        record: buildRecord(1902, 'task_message', {}),
        keyID: 'beef4444-0000-4000-8000-000000000902',
        content: '{"body":"Look for frogs."}',
      },
    ],
    sql: [
      `INSERT INTO tasks (task_id,is_conversation,state,created_sequence,read_cursor,last_inbox_sequence,started_by)
       VALUES ('pondwatch1',0,'waiting',1900,1902,1902,'conversation')`,
      "INSERT INTO task_runs (run_id,task_id,opened_sequence) VALUES ('watch','pondwatch1',1903)",
      "INSERT INTO task_messages (message_id,from_task,to_task,sent_sequence) VALUES ('note','conversation','pondwatch1',1902)",
    ],
  };
}
