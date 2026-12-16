// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Actor } from '@heynixie/core';
import { apiImplementer } from '../api-implementer.ts';
import { pickActorRole } from '../pick-actor-role.ts';
import { readDone } from '../read-done.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';
import { NOTEBOOK_SCHEMAS } from './notebook-schemas.ts';
import type { PortLink, PortVersion } from './notebook-schemas.ts';

const DEFAULT_LIMIT = 50;

// Each procedure calls the notebook's own operation as the owner, which reads a private note as
// missing, so no words of one reach the client.
export function createNotebookProcedures(ports: APIPorts) {
  return {
    // A query or a tag runs notebook.find, anything else notebook.list. The page cursor is the last
    // note's edited time and ID.
    list: apiImplementer.notebook.list.handler(async (options) => {
      const input = options.input;
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);
      const limit = input.limit ?? DEFAULT_LIMIT;
      const after = parseCursor(input.after);

      if (after === 'invalid') {
        throw errors.INVALID({ data: { issue: 'set after to the next of an earlier page' } });
      }

      const isFind = input.query !== undefined || input.tag !== undefined;
      const operation = isFind ? 'notebook.find' : 'notebook.list';

      const listed = await ports.callAs(owner)(operation, {
        ...(input.query === undefined ? {} : { text: input.query }),
        ...(input.tag === undefined ? {} : { tag: input.tag }),
        ...(input.include === undefined ? {} : { include: input.include }),
        ...(after === null ? {} : { after }),
        limit: limit + 1,
      });

      // One note more than the page shows says whether a next page exists.
      const fetched = NOTEBOOK_SCHEMAS.summaries.parse(readDone(listed, errors));
      const notes = fetched.slice(0, limit);
      const last = notes.at(-1);

      const next =
        fetched.length > limit && last !== undefined ? `${last.editedAtMs}:${last.noteID}` : null;

      return { notes, next };
    }),

    read: apiImplementer.notebook.read.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const read = await ports.callAs(owner)('notebook.read', { noteID: options.input.noteID });

      const value = NOTEBOOK_SCHEMAS.read.parse(readDone(read, errors));

      if (value.kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      return {
        ...value.note,
        links: value.note.links.map((link) => toLink(link)),
        linkedFrom: value.note.linkedFrom.map((link) => toLink(link)),
      };
    }),

    versions: apiImplementer.notebook.versions.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const read = await ports.callAs(owner)('notebook.versions', { noteID: options.input.noteID });

      const value = NOTEBOOK_SCHEMAS.versions.parse(readDone(read, errors));

      if (value.kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      const actors = ports.actors();

      return {
        versions: value.versions.map((version) => toVersion(version, actors)),
      };
    }),

    forget: apiImplementer.notebook.forget.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const forgot = await ports.callAs(owner)('notebook.forget', {
        noteID: options.input.noteID,
        version: options.input.version,
      });

      const value = NOTEBOOK_SCHEMAS.forget.parse(readDone(forgot, errors));

      if (value.kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      if (value.kind === 'stale') {
        throw errors.STALE_VERSION();
      }

      return { state: value.kind };
    }),
  };
}

function parseCursor(after: string | undefined) {
  if (after === undefined) {
    return null;
  }

  const split = after.indexOf(':');
  const editedAtMs = Number(after.slice(0, split));
  const noteID = after.slice(split + 1);

  if (split < 1 || !Number.isSafeInteger(editedAtMs) || noteID === '') {
    return 'invalid' as const;
  }

  return { editedAtMs, noteID };
}

function toLink(link: PortLink) {
  const to =
    link.to.kind === 'note'
      ? { kind: 'note' as const, id: link.to.noteID }
      : { kind: 'event' as const, id: link.to.eventID };

  return { ...link, to };
}

function toVersion(version: PortVersion, actors: readonly Actor[]) {
  const author = pickActorRole(version.actorID, actors);

  if (!('eventID' in version)) {
    return { hidden: true as const, version: version.version, atMs: version.atMs, author };
  }

  return {
    hidden: false as const,
    version: version.version,
    atMs: version.atMs,
    author,
    title: version.title,
    body: version.body,
    tags: version.tags,
  };
}
