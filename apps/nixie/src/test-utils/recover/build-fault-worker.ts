import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { FaultPoint } from './parse-fault-point.ts';

type WorkerConstructor = typeof Worker;

// A Worker constructor that calls kill at the fault point's moment of the first transaction that
// appends its event kind. The store's SQLite worker takes each statement as a message, so watching
// the messages finds the commit, and the store holds no test code.
export function buildFaultWorker(
  NativeWorker: WorkerConstructor,
  point: FaultPoint,
  kill: () => void,
): WorkerConstructor {
  return new Proxy(NativeWorker, {
    construct: (Target, args: ConstructorParameters<WorkerConstructor>) =>
      watchCommits(new Target(...args), point, kill),
  });
}

function watchCommits(worker: Worker, point: FaultPoint, kill: () => void): Worker {
  // commitID is the ID of the message that sent the commit, which the worker's answer repeats
  const watch: { holdsKind: boolean; commitID: unknown } = { holdsKind: false, commitID: null };
  const send: unknown = Reflect.get(worker, 'postMessage');

  invariant(typeof send === 'function', 'a Worker has no postMessage to watch');

  // A worker calls its listeners in the order they were added. This one is added before the store
  // has the worker, so it hears each answer before the store does.
  worker.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (isRecord(event.data) && event.data['ok'] === true && event.data['id'] === watch.commitID) {
      kill();
    }
  });

  const postMessage = (message: unknown, options?: unknown): void => {
    const statement = toStatement(message);

    if (statement.sql.startsWith('begin')) {
      watch.holdsKind = false;
    }

    if (statement.sql.startsWith('insert into "events_log"')) {
      watch.holdsKind ||= getAppendedKind(statement) === point.eventKind;
    }

    if (statement.sql === 'commit' && watch.holdsKind) {
      if (point.moment === 'before-commit') {
        kill();
      } else {
        watch.commitID = statement.id;
      }
    }

    Reflect.apply(send, worker, [message, options]);
  };

  return Object.assign(worker, { postMessage });
}

interface Statement {
  readonly id: unknown;
  readonly sql: string;
  readonly parameters: readonly unknown[];
}

// A message that holds no statement, such as the one that opens the file, reads as empty SQL.
function toStatement(message: unknown): Statement {
  const fields = isRecord(message) ? message : {};
  const sql = fields['sql'];
  const parameters = fields['parameters'];

  return {
    id: fields['id'],
    sql: typeof sql === 'string' ? sql.trim().toLowerCase() : '',
    parameters: Array.isArray(parameters) ? parameters : [],
  };
}

// The insert names its columns in the order of its parameters, one row at a time. Any other shape
// throws, so a change to how nixie writes an event can't leave a fault point that never matches.
function getAppendedKind(statement: Statement): unknown {
  const listed = /^insert into "events_log" \((?<columns>[^)]+)\)/u.exec(statement.sql);
  const columns = listed?.groups?.['columns']?.split(',').map((column) => column.trim()) ?? [];
  const index = columns.indexOf('"kind"');

  invariant(
    index !== -1 && columns.length === statement.parameters.length,
    `the fault watcher finds no event kind in: ${statement.sql}`,
  );

  return statement.parameters[index];
}
