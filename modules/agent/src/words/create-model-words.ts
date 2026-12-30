import type { Actor, ShortIDs, SubjectRef, WiredRead } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ThreadFiles } from '../types.ts';
import { bindShortIDs } from './bind-short-ids.ts';
import { buildShownIssues } from './names/build-shown-issues.ts';
import { buildModelSchema } from './schema/build-model-schema.ts';
import { resolveInput } from './translate/resolve-input.ts';
import { resolveOutput } from './translate/resolve-output.ts';
import type { BoundShortIDs, ModelWords, WordsPlace } from './types.ts';

export interface ModelWordsOptions {
  // The user's IANA zone, such as Australia/Sydney.
  readonly readZone: (wired: WiredRead) => Promise<string>;

  // null for a nixie that keeps no files, so no short ID names one.
  readonly files: Pick<ThreadFiles, 'readInfo' | 'subjectType'> | null;

  // Whether a record is out of an actor's reach. Left out: none is.
  readonly readIsHidden?: (
    wired: WiredRead,
    actor: Pick<Actor, 'id'>,
    subject: SubjectRef,
  ) => Promise<boolean>;
}

// The one translation between what nixie stores and what a model reads and writes. Every surface
// that shows a model an operation takes the same value.
export function createModelWords(options: ModelWordsOptions): ModelWords {
  const held: { shortIDs: ShortIDs | null } = { shortIDs: null };

  const bindTo = (wired: WiredRead | undefined): BoundShortIDs => {
    const shortIDs = held.shortIDs;

    invariant(shortIDs !== null, 'the words were used before the agent started');

    return {
      readShortID: (subject) => shortIDs.readShortID(subject, wired),
      resolve: (shortID) => shortIDs.resolve(shortID, wired),
    };
  };

  // The short IDs that an input may name, which are those of the records its writer can open.
  const bindToWriter = (at: WordsPlace): BoundShortIDs => {
    const bound = bindTo(at.wired);
    const actor = at.actor;
    const readIsHidden = options.readIsHidden;

    if (actor === undefined || readIsHidden === undefined) {
      return bound;
    }

    invariant(at.wired !== undefined, 'the reach of an actor is read in a transaction');

    const wired = at.wired;

    return {
      readShortID: bound.readShortID,
      resolve: async (shortID) => {
        const subject = await bound.resolve(shortID);

        if (subject === null) {
          return null;
        }

        const isHidden = await readIsHidden(wired, actor, subject);

        return isHidden ? null : subject;
      },
    };
  };

  const readZoneAt = (at: WordsPlace): Promise<string> => {
    if (at.zone !== undefined) {
      return Promise.resolve(at.zone);
    }

    invariant(at.wired !== undefined, 'a value that holds a time needs a zone or a transaction');

    return options.readZone(at.wired);
  };

  const fileType = options.files?.subjectType ?? null;

  return {
    readZone: options.readZone,
    resolveInput: (schema, input, at = {}) =>
      resolveInput(schema, input, {
        shortIDs: bindToWriter(at),
        fileType,
        readZone: () => readZoneAt(at),
      }),
    resolveOutput: (schema, value, reader) =>
      resolveOutput(schema, value, {
        shortIDs: bindTo(reader.wired),
        fileType,
        readZone: () => readZoneAt(reader),
        times: reader.times ?? 'shown',
        names: reader.names ?? 'shown',
        readFile: (fileID) =>
          reader.threadID === null || options.files === null
            ? Promise.resolve(null)
            : options.files.readInfo(reader.threadID, fileID, reader.wired),
      }),
    buildSchema: buildModelSchema,
    buildIssues: buildShownIssues,
    [bindShortIDs]: (shortIDs) => {
      held.shortIDs = shortIDs;
    },
  };
}
