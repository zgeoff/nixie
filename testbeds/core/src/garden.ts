import { operation } from '@heynixie/core';
import type { Feature, Operation, Parsed, Worker } from '@heynixie/core';

export interface SowInput {
  readonly crop: string;
}

interface EraseInput {
  readonly type: string;
  readonly id: string;
}

export interface GardenOperations {
  readonly 'garden.sow': Operation<SowInput, { packetID: string }>;
  readonly 'garden.count': Operation<Readonly<Record<never, never>>, number>;
  readonly 'garden.erase': Operation<EraseInput, readonly string[]>;
  readonly 'garden.sow-with-nettle': Operation<SowInput, string>;
  readonly 'garden.sow-later': Operation<SowInput, Promise<string>>;
}

export interface GardenOptions {
  readonly weeder?: Worker;
}

// A synthetic feature that exercises every part of the author surface. Sowing a nettle appends its
// event and then throws, so a test can see the append roll back.
export function garden(options: GardenOptions = {}): Feature<GardenOperations> {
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
    projections: [
      {
        owner: 'garden',
        name: 'packets',
        version: '1',
        kinds: ['garden.sown', 'garden.weeded'],
        reset: (sql) => {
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
      },
    ],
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

          return { packetID };
        },
      }),

      // Erases any subject, such as a hold, so a test can forget what an actor sent.
      'garden.erase': operation({
        parse: parseEraseInput,
        run: (tx, input: EraseInput) =>
          tx.erase({ subject: { type: input.type, id: input.id } }).erasedEventIDs,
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
  if (typeof input !== 'object' || input === null || !('type' in input) || !('id' in input)) {
    return { kind: 'invalid', issue: 'send { type, id } naming the subject to erase' };
  }

  if (typeof input.type !== 'string' || typeof input.id !== 'string') {
    return { kind: 'invalid', issue: 'send type and id as strings' };
  }

  return { kind: 'valid', input: { type: input.type, id: input.id } };
}
