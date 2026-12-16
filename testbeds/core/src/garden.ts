import { operation } from '@heynixie/core';
import type {
  CallContext,
  Feature,
  HoldScope,
  Operation,
  Parsed,
  PayloadOpened,
  PrepareScope,
  Projection,
  Worker,
} from '@heynixie/core';

export interface SowInput {
  readonly crop: string;
}

type EraseInput = { readonly eventID: string } | { readonly type: string; readonly id: string };

interface EventInput {
  readonly eventID: string;
}

interface TextsInput {
  readonly texts: readonly string[];
}

interface PacketInput {
  readonly packetID: string;
}

interface PhotoInput {
  readonly eventID: string;
  readonly attachmentID: string;
}

type PhotoRead =
  | { readonly kind: 'present'; readonly text: string }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged' };

interface CopiedPacket {
  readonly crop: string;
  readonly readBy: string;
  readonly context: CallContext;
}

interface StampInput {
  readonly stamp: string;
}

export interface GardenOperations {
  readonly 'garden.sow': Operation<SowInput, { packetID: string }>;
  readonly 'garden.count': Operation<Readonly<Record<string, never>>, number>;
  readonly 'garden.erase': Operation<EraseInput, readonly string[]>;
  readonly 'garden.sow-with-nettle': Operation<SowInput, string>;
  readonly 'garden.sow-later': Operation<SowInput, Promise<string>>;
  readonly 'garden.stamp': Operation<StampInput, string>;
  readonly 'garden.read-payload': Operation<EventInput, PayloadOpened>;
  readonly 'garden.fingerprint': Operation<TextsInput, readonly string[]>;
  readonly 'garden.erase-in-attempt': Operation<EventInput, PayloadOpened>;
  readonly 'garden.sow-in-attempt': Operation<SowInput, PayloadOpened>;
  readonly 'garden.sow-prepared': Operation<SowInput, { crop: string }, string>;
  readonly 'garden.copy-prepared': Operation<PacketInput, CopiedPacket, CopiedPacket>;
  readonly 'garden.sow-with-photo': Operation<SowInput, PhotoInput>;
  readonly 'garden.read-photo': Operation<PhotoInput, PhotoRead>;
  readonly 'garden.withdraw': Operation<HoldScope, number>;
}

export interface GardenOptions {
  readonly weeder?: Worker;

  // Makes the packets projection throw on reset, as a broken projection would.
  readonly failsReset?: boolean;

  // Leaves the packets projection out, as a plan that drops a projection would.
  readonly leavesOutPackets?: boolean;

  // Prepares the crop that garden.sow-prepared sows. Without it, the crop is labelled at once.
  readonly preparer?: (crop: string) => Promise<string>;

  // Runs in garden.copy-prepared's prepare before it reads, so a test can use or keep its scope.
  readonly copier?: (scope: PrepareScope) => Promise<void>;
}

// A synthetic feature that exercises every part of the author surface. Sowing a nettle appends its
// event and then throws, so a test can see the append roll back.
export function garden(options: GardenOptions = {}): Feature<GardenOperations> {
  const packets: Projection = {
    owner: 'garden',
    name: 'packets',
    version: '1',
    kinds: ['garden.sown', 'garden.weeded'],
    reset: (sql) => {
      if (options.failsReset === true) {
        throw new Error('the packets projection could not reset');
      }

      sql.run('DELETE FROM garden_packets');
    },
    apply: (sql, event) => {
      const crop = event.data['crop'];

      if (event.kind !== 'garden.sown' || typeof crop !== 'string') {
        return;
      }

      sql.run(
        'INSERT INTO garden_packets (packet_id, crop, sown_by) VALUES (?, ?, ?)',
        event.subject.id,
        crop,
        event.actorID,
      );
    },
    forget: (sql, event) => {
      sql.run('DELETE FROM garden_packets WHERE packet_id = ?', event.subject.id);
    },
  };

  return {
    name: 'garden',
    schema: {
      owner: 'garden',
      revisions: [
        {
          name: 'create-packets',
          statements: [
            'CREATE TABLE garden_packets (packet_id TEXT PRIMARY KEY, crop TEXT NOT NULL, sown_by TEXT NOT NULL)',
          ],
        },
      ],
    },
    projections: options.leavesOutPackets === true ? [] : [packets],
    operations: {
      'garden.sow': operation({
        parse: parseSowInput,
        run: (tx, input: SowInput) => {
          const packetID = tx.newID();

          tx.append({
            kind: 'garden.sown',
            subject: { type: 'packet', id: packetID },
            payload: { crop: input.crop },
          });

          if (input.crop === 'nettle') {
            throw new Error('nettles sting the planter');
          }

          if (input.crop.startsWith('thistle')) {
            throw new Error(`the planter dropped ${input.crop}`);
          }

          return { packetID };
        },
      }),

      // Erases one event, or every event of a subject such as a hold, so a test can forget what an
      // actor sent.
      'garden.erase': operation({
        parse: parseEraseInput,
        run: (tx, input: EraseInput) => {
          const target = 'eventID' in input ? { eventID: input.eventID } : { subject: input };

          return tx.erase(target).erasedEventIDs;
        },
      }),

      // Opens any event's payload, so a test can see what readPayload answers.
      // Erases and reads an event in a scope that then throws, and reads it again after the roll back.
      'garden.erase-in-attempt': operation({
        parse: parseEventInput,
        run: (tx, input: EventInput) => {
          tx.attempt((inner) => {
            inner.erase({ eventID: input.eventID });
            inner.readPayload(input.eventID);
            throw new Error('the scope rolls back');
          });

          return tx.readPayload(input.eventID);
        },
      }),

      // Sows and reads the packet in a scope that then throws, and reads it again after the roll back.
      'garden.sow-in-attempt': operation({
        parse: parseSowInput,
        run: (tx, input: SowInput) => {
          let eventID = '';

          tx.attempt((inner) => {
            eventID = inner.append({
              kind: 'garden.sown',
              subject: { type: 'packet', id: inner.newID() },
              payload: { crop: input.crop },
            }).eventID;

            inner.readPayload(eventID);
            throw new Error('the scope rolls back');
          });

          return tx.readPayload(eventID);
        },
      }),

      'garden.fingerprint': operation({
        parse: (input: unknown) => parseTexts(input),
        run: (tx, input: TextsInput) => input.texts.map((text) => tx.fingerprint(text)),
      }),

      'garden.read-payload': operation({
        parse: parseEventInput,
        run: (tx, input: EventInput) => tx.readPayload(input.eventID),
      }),

      // Its parse makes a new stamp each time it runs, so a test can see which parse the run got.
      'garden.stamp': operation({
        parse: () => ({ kind: 'valid', input: { stamp: crypto.randomUUID() } }),
        run: (_tx, input: StampInput) => input.stamp,
      }),

      'garden.withdraw': operation({
        parse: parseHoldScope,
        run: (tx, input: HoldScope) => tx.withdrawHolds(input),
      }),

      // Sows the crop, then tries a nettle in a nested scope that throws.
      'garden.sow-with-nettle': operation({
        parse: parseSowInput,
        run: (tx, input: SowInput) => {
          tx.append({
            kind: 'garden.sown',
            subject: { type: 'packet', id: tx.newID() },
            payload: { crop: input.crop },
          });

          const attempt = tx.attempt((inner) => {
            inner.append({
              kind: 'garden.sown',
              subject: { type: 'packet', id: inner.newID() },
              payload: { crop: 'nettle' },
            });

            throw new Error('nettles sting the planter');
          });

          return attempt.kind;
        },
      }),

      // Written without the operation helper, which refuses a promise, to show core refuses it too.
      'garden.sow-later': {
        parse: parseSowInput,
        run: (tx, input) => {
          tx.append({
            kind: 'garden.sown',
            subject: { type: 'packet', id: tx.newID() },
            payload: { crop: input.crop },
          });

          return Promise.resolve('sown');
        },
      },

      // Sows the crop its prepare labelled, so a test can see what prepare handed the run.
      'garden.sow-prepared': operation({
        parse: parseSowInput,
        prepare: (input: SowInput) =>
          options.preparer?.(input.crop) ?? Promise.resolve(`labelled ${input.crop}`),
        run: (tx, _input: SowInput, crop: string) => {
          tx.append({
            kind: 'garden.sown',
            subject: { type: 'packet', id: tx.newID() },
            payload: { crop },
          });

          return { crop };
        },
      }),

      // Copies a packet's crop, read in prepare, so a test can see what prepare reads and as whom.
      'garden.copy-prepared': operation({
        parse: parsePacketInput,
        prepare: async (input: PacketInput, _signal: AbortSignal, scope: PrepareScope) => {
          await options.copier?.(scope);

          return scope.read((tx) => {
            const row = tx.get(
              'SELECT crop FROM garden_packets WHERE packet_id = ?',
              input.packetID,
            );

            if (row === undefined) {
              throw new Error(`no packet ${input.packetID} is sown`);
            }

            return { crop: String(row['crop']), readBy: tx.actor.actorID, context: scope.context };
          });
        },
        run: (_tx, _input: PacketInput, copied: CopiedPacket) => copied,
      }),

      // Sows a crop with a photo of it as an attachment, so a test can read the photo back.
      'garden.sow-with-photo': operation({
        parse: parseSowInput,
        run: (tx, input: SowInput) => {
          const attachmentID = tx.newID();

          const sown = tx.append({
            kind: 'garden.sown',
            subject: { type: 'packet', id: tx.newID() },
            payload: { crop: input.crop },
            attachments: [
              { attachmentID, bytes: new TextEncoder().encode(`photo of ${input.crop}`) },
            ],
          });

          return { eventID: sown.eventID, attachmentID };
        },
      }),

      // Opens any event's attachment, so a test can see what readAttachment answers.
      'garden.read-photo': operation({
        parse: parsePhotoInput,
        run: (tx, input: PhotoInput): PhotoRead => {
          const opened = tx.readAttachment(input.eventID, input.attachmentID);

          return opened.kind === 'present'
            ? { kind: 'present', text: new TextDecoder().decode(opened.bytes) }
            : { kind: opened.kind };
        },
      }),

      'garden.count': operation({
        parse: () => ({ kind: 'valid', input: {} }),
        run: (tx) => Number(tx.get('SELECT COUNT(*) AS n FROM garden_packets')?.['n'] ?? 0),
      }),
    },
    ...(options.weeder === undefined ? {} : { workers: [options.weeder] }),
  };
}

function parseSowInput(input: unknown): Parsed<SowInput> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('crop' in input) ||
    typeof input.crop !== 'string'
  ) {
    return { kind: 'invalid', issue: 'send { crop } with the crop to sow' };
  }

  return { kind: 'valid', input: { crop: input.crop } };
}

function parseEraseInput(input: unknown): Parsed<EraseInput> {
  if (typeof input === 'object' && input !== null && 'eventID' in input) {
    return typeof input.eventID === 'string'
      ? { kind: 'valid', input: { eventID: input.eventID } }
      : { kind: 'invalid', issue: 'send eventID as a string' };
  }

  if (typeof input !== 'object' || input === null || !('type' in input) || !('id' in input)) {
    return { kind: 'invalid', issue: 'send { type, id } naming the subject to erase' };
  }

  if (typeof input.type !== 'string' || typeof input.id !== 'string') {
    return { kind: 'invalid', issue: 'send type and id as strings' };
  }

  return { kind: 'valid', input: { type: input.type, id: input.id } };
}

function parseEventInput(input: unknown): Parsed<EventInput> {
  if (
    typeof input === 'object' &&
    input !== null &&
    'eventID' in input &&
    typeof input.eventID === 'string'
  ) {
    return { kind: 'valid', input: { eventID: input.eventID } };
  }

  return { kind: 'invalid', issue: 'send { eventID } naming the event to open' };
}

function parseTexts(input: unknown): Parsed<TextsInput> {
  if (typeof input !== 'object' || input === null || !('texts' in input)) {
    return { kind: 'invalid', issue: 'send { texts } with the strings to fingerprint' };
  }

  const texts = input.texts;

  if (!Array.isArray(texts) || !texts.every((text) => typeof text === 'string')) {
    return { kind: 'invalid', issue: 'send texts as an array of strings' };
  }

  return { kind: 'valid', input: { texts: texts.filter((text) => typeof text === 'string') } };
}

function parseHoldScope(input: unknown): Parsed<HoldScope> {
  if (typeof input !== 'object' || input === null) {
    return { kind: 'invalid', issue: 'send { taskID } or { jobID } for the holds to withdraw' };
  }

  const taskID = 'taskID' in input && typeof input.taskID === 'string' ? input.taskID : undefined;
  const jobID = 'jobID' in input && typeof input.jobID === 'string' ? input.jobID : undefined;

  return {
    kind: 'valid',
    input: {
      ...(taskID === undefined ? {} : { taskID }),
      ...(jobID === undefined ? {} : { jobID }),
    },
  };
}

function parsePacketInput(input: unknown): Parsed<PacketInput> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('packetID' in input) ||
    typeof input.packetID !== 'string'
  ) {
    return { kind: 'invalid', issue: 'send { packetID } with the packet to copy' };
  }

  return { kind: 'valid', input: { packetID: input.packetID } };
}

function parsePhotoInput(input: unknown): Parsed<PhotoInput> {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('eventID' in input) ||
    !('attachmentID' in input) ||
    typeof input.eventID !== 'string' ||
    typeof input.attachmentID !== 'string'
  ) {
    return { kind: 'invalid', issue: 'send { eventID, attachmentID } with the photo to read' };
  }

  return { kind: 'valid', input: { eventID: input.eventID, attachmentID: input.attachmentID } };
}
