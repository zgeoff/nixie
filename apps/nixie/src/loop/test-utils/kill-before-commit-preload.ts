// The heavy test preloads this into a child nixie, so the process dies inside the transaction that
// records the event kind the test names, after every write and before the commit. It writes each event kind the
// transaction held to the mark file first, so the test can show what the kill rolled back.
import { writeFileSync } from 'node:fs';
import invariant from 'tiny-invariant';

const markPath = process.env['NIXIE_KILL_MARK'] ?? '';
const killedKind = process.env['NIXIE_KILL_KIND'] ?? '';

// Which commit of the kind it dies in, counted from 1.
const killedTime = Number(process.env['NIXIE_KILL_TIME'] ?? '1');
const held: string[] = [];
let seen = 0;
let isArmed = false;
const nativePostMessage: unknown = Reflect.get(Worker.prototype, 'postMessage');

invariant(typeof nativePostMessage === 'function', 'Worker has no postMessage to wrap');

// The store's SQLite worker takes each query as a message, so watching the messages sees each write
// and the commit in order, with no hook in the store.
Worker.prototype.postMessage = function postMessage(
  this: Worker,
  message: unknown,
  options?: Bun.StructuredSerializeOptions | Bun.Transferable[],
): void {
  watchQuery(message);

  Reflect.apply(nativePostMessage, this, [message, options]);
};

function watchQuery(message: unknown): void {
  if (typeof message !== 'object' || message === null || !('sql' in message)) {
    return;
  }

  const sql = String(message.sql).trim().toLowerCase();

  if (sql === 'begin' || sql.startsWith('begin ')) {
    held.length = 0;
  }

  const parameters =
    'parameters' in message && Array.isArray(message.parameters) ? message.parameters : [];

  if (sql.startsWith('insert into "events_log"')) {
    const kinds = parameters.filter(
      (value): value is string => typeof value === 'string' && /^[a-z]+\.[a-z.-]+$/u.test(value),
    );

    held.push(...kinds);

    if (kinds.includes(killedKind)) {
      seen += 1;
      isArmed ||= seen >= killedTime;
    }
  }

  if (isArmed && sql === 'commit') {
    writeFileSync(markPath, JSON.stringify(held));

    process.kill(process.pid, 'SIGKILL');
  }
}
