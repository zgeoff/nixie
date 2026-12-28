import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isRecord } from './is-record.ts';
import { parseJSONOrNull } from './parse-json-or-null.ts';
import { renderAPIError } from './render-api-error.ts';
import type { ChargeReason, GatewayLog, Period } from './types.ts';

interface Count {
  start: string;
  resetsAt: string;
  micros: number;
  raise: number | null;
  trippedAt: string | null;
}

type Counts = Record<Period, Count>;

interface Store {
  version: 4;
  lost?: true;
  providers: { anthropic: Counts };
  routes: { preview: Counts };
  sandboxes: Record<string, never>;
  lastLimitRevision?: number;
}

export function createCounter(
  path: string,
  limits: Record<Period, number>,
  clock: () => number,
  log: GatewayLog,
) {
  let failure: 'lost' | 'update_failed' | null = null;
  let outstanding = 0;

  const write = (store: Store) => {
    const part = `${path}.part`;

    try {
      writeFileSync(part, JSON.stringify(store), { mode: 0o600 });
      renameSync(part, path);
    } catch (error) {
      log({ event: 'counter.write_failed' });
      throw error;
    }
  };

  const read = () => {
    const text = readFileSync(path, 'utf8');

    return parseStore(parseJSONOrNull(text));
  };

  try {
    const initial = read();

    if (initial.lost) {
      log({ event: 'count.lost', reason: 'stored' });
    }
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      log({ event: 'counter.read_failed' });
      throw error;
    }

    const now = new Date(clock());

    write({
      version: 4,
      providers: { anthropic: buildCounts(now) },
      routes: { preview: buildCounts(now) },
      sandboxes: {},
    });
  }

  // The sidecar is the sole writer. Keep the read, reset and atomic replacement in one synchronous turn.
  const update = (micros?: number) => {
    let store: Store;

    try {
      store = read();
    } catch (error) {
      log({ event: 'counter.read_failed' });
      throw error;
    }

    const now = new Date(clock());

    const trips: Period[] = [];
    let changed = micros !== undefined && micros !== 0;

    for (const counts of [store.providers.anthropic, store.routes.preview]) {
      for (const name of ['day', 'month'] as const) {
        if (Date.parse(counts[name].resetsAt) <= now.getTime()) {
          counts[name] = buildCount(name, now);
          changed = true;
        }

        const count = counts[name];

        count.micros += micros ?? 0;

        check(Number.isSafeInteger(count.micros));

        const reached =
          counts === store.providers.anthropic && count.micros >= toMicros(limits[name]);

        if (reached !== (count.trippedAt !== null)) {
          if (reached) {
            trips.push(name);
          }

          count.trippedAt = reached ? now.toISOString() : null;
          changed = true;
        }
      }
    }

    if (micros !== undefined && outstanding === 0 && failure === null) {
      delete store.lost;
      changed = true;
    } else if (!store.lost && (outstanding > 0 || micros !== undefined)) {
      store.lost = true;
      changed = true;
    }

    if (changed) {
      write(store);

      if (trips.length > 0) {
        log({ event: 'limit.reached', periods: trips });
      }
    }

    return store;
  };

  const admit = (stage: 'check' | 'forward') => {
    let store: Store;

    try {
      store = update();
    } catch {
      return renderAPIError(
        503,
        'api_error',
        'the model gateway cannot read or update its counter store, so it refuses every request',
      );
    }

    if (failure === 'update_failed') {
      return renderAPIError(
        503,
        'api_error',
        'the model gateway could not record a charge. An operator must reconcile the counter store, clear the lost mark and restart the gateway',
      );
    }

    if (failure === 'lost') {
      return renderAPIError(
        503,
        'api_error',
        'the model gateway lost a count. Wait for pending replies to finish before clearing the lost mark in the counter store',
      );
    }

    if (store.lost && outstanding === 0) {
      return renderAPIError(
        503,
        'api_error',
        'the model gateway lost the count of a reply, so it refuses every request until an operator clears the mark in its counter store',
      );
    }

    for (const name of ['day', 'month'] as const) {
      if (store.providers.anthropic[name].trippedAt !== null) {
        return renderAPIError(
          403,
          'limit_reached',
          `the model gateway reached the ${name} limit of the provider anthropic, so it refuses every further request on every route of it until the ${name} resets`,
          { route: 'preview', provider: 'anthropic', counter: `provider_${name}` },
        );
      }
    }

    // The sole writer owns the v4 lost mark while replies are pending. A restart or rollback
    // has no outstanding requests and must treat the same mark as a lost count.
    if (stage === 'forward') {
      if (!store.lost) {
        try {
          write({ ...store, lost: true });
        } catch {
          return renderAPIError(
            503,
            'api_error',
            'the model gateway cannot write its counter store',
          );
        }
      }

      outstanding++;
    }

    return null;
  };

  const record = (dollars: number | null, reason: ChargeReason, estimated: boolean) => {
    outstanding--;

    try {
      if (dollars === null) {
        failure ??= 'lost';

        log({ event: 'count.lost', reason });
        update(0);
      } else {
        const micros = toMicros(dollars);

        if (estimated) {
          log({ event: 'count.estimated', reason, micros });
        }

        update(micros);
      }

      if (outstanding === 0 && failure === 'lost') {
        failure = null;
      }
    } catch {
      failure = 'update_failed';

      log({ event: 'count.lost', reason: 'update_failed' });
    }
  };

  return { admit, count: record };
}

function parseStore(value: unknown): Store {
  check(
    isRecord(value) &&
      value['version'] === 4 &&
      (value['lost'] === undefined || value['lost'] === true),
  );

  check(
    Object.keys(value).every((key) =>
      ['version', 'routes', 'providers', 'sandboxes', 'lastLimitRevision', 'lost'].includes(key),
    ),
  );

  const sandboxes = value['sandboxes'];
  const routes = value['routes'];
  const providers = value['providers'];

  check(isRecord(sandboxes) && Object.keys(sandboxes).length === 0);
  check(isRecord(routes) && Object.keys(routes).length === 1);
  check(isRecord(providers) && Object.keys(providers).length === 1);

  const store: Store = {
    version: 4,
    providers: { anthropic: parseCounts(providers['anthropic']) },
    routes: { preview: parseCounts(routes['preview']) },
    sandboxes: {},
  };

  if (value['lost']) {
    store.lost = true;
  }

  const revision = value['lastLimitRevision'];

  if (revision !== undefined) {
    check(isAmount(revision) && Number.isSafeInteger(revision));

    store.lastLimitRevision = revision;
  }

  return store;
}

function check(condition: boolean): asserts condition {
  if (!condition) {
    throw new Error('Invalid preview counter');
  }
}

function parseCounts(value: unknown): Counts {
  check(isRecord(value) && Object.keys(value).length === 2);

  const parseCount = (count: unknown): Count => {
    check(isRecord(count) && Object.keys(count).length === 5);

    const start = count['start'];
    const resetsAt = count['resetsAt'];
    const micros = count['micros'];
    const raise = count['raise'];
    const trippedAt = count['trippedAt'];

    check(
      typeof start === 'string' &&
        /^\d{4}-\d\d-\d\d$/u.test(start) &&
        isTime(resetsAt) &&
        Number.isSafeInteger(micros) &&
        isAmount(micros) &&
        (raise === null || isAmount(raise)) &&
        (trippedAt === null || isTime(trippedAt)),
    );

    return { start, resetsAt, micros, raise, trippedAt };
  };

  const day = parseCount(value['day']);
  const month = parseCount(value['month']);

  const start = new Date(day.start);

  check(Number.isFinite(start.getTime()));

  const expected = buildCounts(start);

  check(day.start === expected.day.start && month.start === expected.month.start);
  check(isReset(day.resetsAt, expected.day.resetsAt));
  check(isReset(month.resetsAt, expected.month.resetsAt));

  return { day, month };
}

function isTime(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z$/u.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function buildCounts(now: Date): Counts {
  return { day: buildCount('day', now), month: buildCount('month', now) };
}

function buildCount(period: Period, now: Date): Count {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const start = period === 'day' ? now : new Date(Date.UTC(year, month, 1));
  const end = period === 'day' ? Date.UTC(year, month, day + 1) : Date.UTC(year, month + 1, 1);

  return {
    start: start.toISOString().slice(0, 10),
    resetsAt: new Date(end).toISOString(),
    micros: 0,
    raise: null,
    trippedAt: null,
  };
}

function isReset(value: string, expected: string): boolean {
  return (
    value.slice(0, 10) === expected.slice(0, 10) &&
    /^T00:00(?::00(?:\.0+)?)?Z$/u.test(value.slice(10))
  );
}

function toMicros(dollars: number) {
  return dollars > 0 ? Math.max(1, Math.round(dollars * 1e6)) : 0;
}
