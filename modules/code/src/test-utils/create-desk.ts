import { defineFeature, done, field } from '@heynixie/kernel';
import type { ActionOrigin, EventID } from '@heynixie/kernel';
import { z } from 'zod';
import type { CodeSkill, CodeText } from '../types.ts';

const readInput = z.object({ noteID: field.id('desk.note') });
const wordsPayload = z.object({ text: z.string() });

interface Kept {
  readonly eventID: EventID;

  // the one thread that may read it, or null for no such limit
  readonly threadID: string | null;
}

// Keeps notes, pages and skills in sealed events, and lends their words to a program, as the
// notebook, web fetches and skills would. A forget of one takes what a program read of it.
export function createDesk() {
  const kit = defineFeature<object>()({
    name: 'desk',
    subjects: {
      note: { shortIDPrefix: 'dsn', forget: 'plain' },
      page: { shortIDPrefix: 'dsp', forget: 'plain' },
      skill: { shortIDPrefix: 'dss', forget: 'plain' },
    },
    migrations: [],
  });

  const kept = new Map<string, Kept>();

  const write = kit.port(
    async (
      tx,
      type: 'desk.note' | 'desk.page' | 'desk.skill',
      text: string,
      marks: Partial<Omit<Kept, 'eventID'>>,
    ) => {
      const subject = tx.newSubject(type);

      const event = await tx.append({
        kind: 'desk.written',
        subject,
        copies: [],
        payload: { text },
      });

      kept.set(subject.id, { eventID: event.eventID, threadID: null, ...marks });

      return subject.id;
    },
  );

  const rewrite = kit.port(async (tx, noteID: string, text: string) => {
    const event = await tx.append({
      kind: 'desk.written',
      subject: { type: 'desk.note', id: noteID },
      copies: [],
      payload: { text },
    });

    kept.set(noteID, { eventID: event.eventID, threadID: null });
  });

  const notes = kit.readPort(
    async (tx, action: ActionOrigin, id: string): Promise<CodeText | 'not-allowed' | null> => {
      const subject = { type: 'desk.note', id };

      if (!action.mayUse('desk.read', [subject])) {
        return 'not-allowed';
      }

      const note = kept.get(id);
      const opened = note === undefined ? null : await tx.readPayload(note.eventID);

      return note === undefined || opened?.kind !== 'present'
        ? null
        : { subject, text: wordsPayload.parse(opened.payload).text };
    },
  );

  const pages = kit.readPort(
    async (tx, action: ActionOrigin, id: string): Promise<CodeText | null> => {
      const page = kept.get(id);

      if (page === undefined || page.threadID !== action.cause.at(-1)?.id) {
        return null;
      }

      const opened = await tx.readPayload(page.eventID);

      return opened.kind === 'present'
        ? {
            subject: { type: 'desk.page', id },
            text: wordsPayload.parse(opened.payload).text,
          }
        : null;
    },
  );

  // Each skill's files by name, for the one thread that has it on its list. A skill with no record
  // is one that a feature brings.
  const skills = new Map<string, { threadID: string; skill: CodeSkill }>();

  const readSkill = kit.readPort(
    (_tx, action: ActionOrigin, name: string): Promise<CodeSkill | null> => {
      const listed = skills.get(name);
      const isListed = listed?.threadID === action.cause.at(-1)?.id;
      const skill = isListed ? (listed?.skill ?? null) : null;

      return Promise.resolve(skill);
    },
  );

  const feature = kit.feature({
    projections: [
      kit.projection({
        name: 'written',
        version: 1,
        kinds: ['desk.written'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'desk.read': kit.operation({
        description: 'Reads a note.',
        input: readInput,
        output: z.null(),
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Read a note', fields: [] }),
        apply: () => Promise.resolve(done(null)),
      }),
    },
  });

  return {
    feature,
    write,
    rewrite,
    skills,
    ports: {
      notes: { subjectType: 'desk.note', read: notes },
      pages: { subjectType: 'desk.page', read: pages },
      readSkill,
    } as const,
  };
}
