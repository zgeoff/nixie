// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Actor } from '@heynixie/core';
import { match } from 'ts-pattern';
import { apiImplementer } from '../api-implementer.ts';
import { pickActorRole } from '../pick-actor-role.ts';
import { readDone } from '../read-done.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';
import { MEMORY_SCHEMAS } from './memory-schemas.ts';
import type { PortItem, PortRefused } from './memory-schemas.ts';

const DEFAULT_LIMIT = 20;

type Change = 'retire' | 'restore';

// Each procedure calls memory's own operation as the owner, so its checks, grants and holds apply.
export function createMemoryProcedures(ports: APIPorts) {
  const change = (name: Change) =>
    apiImplementer.memory[name].handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const written = await ports.callAs(owner)(`memory.${name}`, options.input);

      const value = MEMORY_SCHEMAS.written.parse(readDone(written, errors));

      if (value.kind === 'refused') {
        throw toChangeError(value, errors);
      }

      return { itemID: value.itemID, version: value.version };
    });

  return {
    find: apiImplementer.memory.find.handler(async (options) => {
      const input = options.input;
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const recalled = await ports.callAs(owner)('memory.recall', {
        query: input.query,
        includeRetired: false,
        includeHistory: false,
        limit: input.limit ?? DEFAULT_LIMIT,
      });

      const value = MEMORY_SCHEMAS.recalled.parse(readDone(recalled, errors));

      return {
        items: value.items.map((item) => ({ ...toItem(item), score: item.search?.score })),
        searchMode: value.searchMode ?? 'keyword',
        fallback: value.fallback ?? null,
      };
    }),

    read: apiImplementer.memory.read.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const recalled = await ports.callAs(owner)('memory.recall', {
        items: [options.input.item],
        includeRetired: true,
        includeHistory: true,
        limit: 1,
      });

      const [item] = MEMORY_SCHEMAS.recalled.parse(readDone(recalled, errors)).items;

      if (item === undefined) {
        throw errors.NOT_FOUND();
      }

      const actors = ports.actors();

      return {
        ...toItem(item),
        history: (item.history ?? []).map((version) => toHistory(version, actors)),
      };
    }),

    retire: change('retire'),
    restore: change('restore'),

    pin: apiImplementer.memory.pin.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const written = await ports.callAs(owner)('memory.pin', options.input);

      const value = MEMORY_SCHEMAS.written.parse(readDone(written, errors));

      if (value.kind === 'refused') {
        throw toChangeError(value, errors);
      }

      return { itemID: value.itemID, version: value.version };
    }),

    forget: apiImplementer.memory.forget.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const forgot = await ports.callAs(owner)('memory.forget', options.input);

      const value = MEMORY_SCHEMAS.forgotten.parse(readDone(forgot, errors));

      if (value.kind === 'refused') {
        throw toChangeError(value, errors);
      }

      return { itemID: value.itemID };
    }),

    notices: apiImplementer.memory.notices.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const listed = await ports.callAs(owner)('memory.notices', {
        limit: options.input.limit ?? DEFAULT_LIMIT,
      });

      const value = MEMORY_SCHEMAS.notices.parse(readDone(listed, errors));
      const actors = ports.actors();

      return {
        notices: value.notices.map((notice) => ({
          noticeID: notice.noticeID,
          atMs: notice.atMs,
          actor: pickActorRole(notice.actorID, actors),
          itemID: notice.itemID,
          shortID: notice.shortID,
          change: notice.change,
          version: notice.version,
          text: notice.text,
          state: notice.state,
          undo: notice.undo,
        })),
      };
    }),

    undo: apiImplementer.memory.undo.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const undone = await ports.callAs(owner)('memory.undo', { notice: options.input.notice });

      const value = MEMORY_SCHEMAS.written.parse(readDone(undone, errors));

      if (value.kind === 'refused') {
        throw toChangeError(value, errors);
      }

      return { itemID: value.itemID, version: value.version };
    }),
  };
}

interface ReasonData {
  readonly data: { readonly reason: string };
}

interface ChangeErrors {
  readonly NOT_FOUND: () => Error;
  readonly STALE_VERSION: () => Error;
  readonly WRONG_STATE: () => Error;
  readonly PINNED_CORE_FULL: () => Error;
  readonly UNTIL_PASSED: (options: ReasonData) => Error;
}

// A change sends no text and cites no events, so the refusals about those are nixie's own fault.
function toChangeError(refused: PortRefused, errors: ChangeErrors): Error {
  return match(refused.code)
    .with('NOT_FOUND', () => errors.NOT_FOUND())
    .with('STALE_VERSION', () => errors.STALE_VERSION())
    .with('NOT_ACTIVE', 'NOT_RETIRED', () => errors.WRONG_STATE())
    .with('PINNED_CORE_FULL', () => errors.PINNED_CORE_FULL())
    .with('UNTIL_PASSED', () => errors.UNTIL_PASSED({ data: { reason: refused.message } }))
    .with(
      'UNKNOWN_EVENT',
      'TEXT_TOO_LONG',
      'INVISIBLE_CHARACTER',
      (code) => new Error(`memory refused a change with ${code}`),
    )
    .exhaustive();
}

function toItem(item: PortItem) {
  return {
    itemID: item.itemID,
    shortID: item.shortID,
    version: item.version,
    state: item.state,
    subject: item.subject,
    provenance: item.provenance,
    text: item.text,
    gist: item.gist,
    topic: item.topic,
    triggers: item.triggers,
    isPinned: item.isPinned,
    untilMs: item.untilMs,
    createdAtMs: item.createdAtMs,
    editedAtMs: item.editedAtMs,
    sources: item.sources,
  };
}

function toHistory(version: NonNullable<PortItem['history']>[number], actors: readonly Actor[]) {
  if (version.isRemoved) {
    return { isRemoved: true as const, version: version.version };
  }

  return {
    isRemoved: false as const,
    version: version.version,
    atMs: version.atMs,
    author: pickActorRole(version.actorID, actors),
    text: version.text,
  };
}
