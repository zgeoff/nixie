import type { Reference, SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { buildFileImport } from '@heynixie/files/import';
import { match } from 'ts-pattern';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE } from '../constants.ts';

// How an earlier system got the picture.
export type ImageImportOrigin =
  | {
      readonly kind: 'drawn';

      // null when the earlier system kept none
      readonly prompt: string | null;

      // the pictures it was made from, each one that the plan or the library holds
      readonly fromImageID: string | null;
      readonly referenceImageIDs: readonly string[];
      readonly profile: string;
      readonly model: string;
    }

  // What the picture was brought in from, so forgetting that forgets the picture.
  | { readonly kind: 'imported'; readonly copies: readonly SubjectRef[] };

export interface ImageImportName {
  readonly text: string;
  readonly atMs: number;

  // the history event that gave the name
  readonly sourceEventID: string;
}

// One picture copied from an earlier system's library.
export interface ImageImport {
  readonly imageID: string;

  // the ID the model already saw for the picture, kept so earlier messages still name it
  readonly shortID: string;
  readonly fileID: string;
  readonly fileShortID: string;

  // a PNG, as the library keeps every picture
  readonly content: Uint8Array;

  // in pixels, such as 1024x1024
  readonly size: string;

  // Whether the picture counts as a photo of the user's, so a draw from it asks first.
  readonly hasPhoto: boolean;
  readonly atMs: number;
  readonly actorID: string;
  readonly origin: ImageImportOrigin;

  // The history event that holds the picture. Forgetting the picture, or its file, erases it too.
  readonly sourceEventID: string;

  // Every other history event that holds the picture's prompt or a name of it, which goes with it.
  readonly quotingEventIDs: readonly string[];
  readonly name: ImageImportName | null;

  // null when it isn't pinned
  readonly pinnedAtMs: number | null;
}

// The sealed bytes of one picture's file, for the import to put where the files service keeps them.
interface ImageImportContent {
  readonly fileID: string;
  readonly sealed: Uint8Array;
}

export interface ImageImportEvents {
  readonly records: readonly ImportRecord[];
  readonly contents: readonly ImageImportContent[];
}

// The events that hold each picture with its file, its name and its pin, each with a fresh event ID,
// for the event log's import to write in order.
export function buildImageImportEvents(
  pictures: readonly ImageImport[],
  newID: () => string,
): ImageImportEvents {
  const built = pictures.map((picture) => buildPictureEvents(picture, newID));

  return {
    records: built.flatMap((picture) => picture.records),
    contents: built.map((picture) => picture.content),
  };
}

function buildPictureEvents(picture: ImageImport, newID: () => string) {
  const subject = { type: IMAGE_SUBJECT_TYPE, id: picture.imageID };
  const origin = picture.origin;
  const sources = origin.kind === 'imported' ? origin.copies : [];
  const copies = sources.map((target): Reference => ({ role: 'copies', target }));
  const base = { actorID: picture.actorID, subject };

  // The files service takes the first copy as what the file was made with.
  const file = buildFileImport(
    {
      fileID: picture.fileID,
      shortID: picture.fileShortID,
      name: 'picture.png',
      mediaType: 'image/png',
      content: picture.content,
      feature: 'images',
      threadIDs: [],
      isListed: false,
      atMs: picture.atMs,
      actorID: picture.actorID,
      references: [
        { role: 'copies', target: subject },
        ...copies,
        buildCopiedFrom(picture.sourceEventID),
      ],
    },
    newID,
  );

  const facts = { file: picture.fileID, size: picture.size, hasPhoto: picture.hasPhoto };

  const made: ImportRecord = {
    ...base,
    eventID: newID(),
    atMs: picture.atMs,
    shortID: picture.shortID,
    references: [
      ...copies,
      ...[picture.sourceEventID, ...picture.quotingEventIDs].map((eventID) =>
        buildCopiedFrom(eventID),
      ),
    ],
    ...match(origin)
      .with({ kind: 'drawn' }, (drawn) => ({
        kind: IMAGE_KINDS.drawn,
        clear: {
          ...facts,
          from: drawn.fromImageID,
          references: drawn.referenceImageIDs,
          profile: drawn.profile,
          model: drawn.model,
        },
        content: {
          kind: 'present' as const,
          payload: drawn.prompt === null ? {} : { prompt: drawn.prompt },
        },
      }))
      .with({ kind: 'imported' }, (imported) => ({
        kind: IMAGE_KINDS.imported,
        clear: {
          ...facts,
          sources: imported.copies
            .filter((target) => target.type === FILE_SUBJECT_TYPE)
            .map((target) => target.id),
        },
        content: { kind: 'present' as const, payload: {} },
      }))
      .exhaustive(),
  };

  const named: ImportRecord[] =
    picture.name === null
      ? []
      : [
          {
            ...base,
            eventID: newID(),
            atMs: picture.name.atMs,
            kind: IMAGE_KINDS.named,
            references: [...copies, buildCopiedFrom(picture.name.sourceEventID)],
            content: { kind: 'present', payload: { name: picture.name.text } },
          },
        ];

  const pinned: ImportRecord[] =
    picture.pinnedAtMs === null
      ? []
      : [
          {
            ...base,
            eventID: newID(),
            atMs: picture.pinnedAtMs,
            kind: IMAGE_KINDS.pinned,
            references: copies,
            content: { kind: 'present', payload: {} },
          },
        ];

  return {
    records: [...file.records, made, ...named, ...pinned],
    content: { fileID: picture.fileID, sealed: file.sealed },
  };
}

function buildCopiedFrom(eventID: string): Reference {
  return { role: 'copied-from', target: { type: 'event', id: eventID } };
}
