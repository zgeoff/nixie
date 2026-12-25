import { done, refuse } from '@heynixie/kernel';
import type {
  ActionOrigin,
  ApplyTx,
  AttemptContext,
  Description,
  Effect,
  InvalidInput,
  Operation,
  Pin,
  ReadTx,
  WriteTx,
} from '@heynixie/kernel';
import { z } from 'zod';
import { ACT_LIMIT_MS, DESKTOP_SUBJECT_TYPE, PAST_LIMIT_MS } from '../constants.ts';
import { requireDesktop } from '../control/require-desktop.ts';
import { writePage } from '../page/write-page.ts';
import type { ViewFiles } from '../page/write-page.ts';
import { readControl } from '../state/read-control.ts';
import { writeFilesChanged } from '../state/write-files-changed.ts';
import type { ComputerScope } from '../types.ts';
import { actIntent, pickActIntent } from './act-intent.ts';
import type { ActIntent } from './act-intent.ts';
import { actRefusal } from './act-refusal.ts';
import type { ActRefusal } from './act-refusal.ts';
import { buildDeskSend } from './build-desk-send.ts';
import type { ActRefused } from './types.ts';

type ActCheckTx = ReadTx<ComputerScope> & { readonly action: ActionOrigin };

interface ActReach {
  // The sites it acts on.
  readonly hosts: readonly string[];

  // Whether it changes anything on a site or on the desktop.
  readonly changesData: boolean;
  readonly effects?: readonly Effect[];
}

export interface ActFields<Input extends object> {
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly effects?: readonly Effect[];
  readonly pins?: Readonly<Partial<Record<keyof Input & string, Pin>>>;
  readonly content?: readonly (keyof Input & string)[];

  // own: the act may contact any site. last: it goes through the last act that did.
  readonly opens: 'last' | 'own';

  // While a person holds the desktop: a look runs, a wait goes once they hand it back, and anything
  // else is refused.
  readonly whileHeld: 'refused' | 'runs' | 'waits';

  // The act may change the desktop's files, whatever came of it.
  readonly changesFiles?: true;
  readonly check?: (
    input: Input,
    tx: ActCheckTx,
  ) => Promise<InvalidInput | { kind: 'refused'; refusal: ActRefusal } | undefined>;
  readonly reach: (input: Input, tx: ReadTx<ComputerScope>) => Promise<ActReach>;
  readonly describe: (
    input: Input,
    tx: ReadTx<ComputerScope>,
  ) => Description | Promise<Description>;
}

// What came of an act that went, before its record.
export interface Acted<Value> {
  readonly kind: 'acted';
  readonly value: Value;
}

// What the record of an act that went is given.
interface Written<Input, Value> {
  readonly by: ActIntent;
  readonly input: Input;
  readonly value: Value;
}

export interface ActSpec<Input extends object, Output, Value> extends ActFields<Input> {
  readonly output: z.ZodType<Output>;
  readonly attempt: (
    context: AttemptContext<ComputerScope>,
    input: Input,
    by: ActIntent,
  ) => Promise<ActRefused | Acted<Value>>;
  readonly write: (tx: WriteTx<ComputerScope>, written: Written<Input, Value>) => Promise<Output>;

  // Left out, a minute.
  readonly timeLimitMs?: number;

  // Refuses an act that waited for an approval once files changed under it.
  readonly checksFiles?: true;
}

type InputIntent<Input> = ActIntent & { readonly desktopID: string; readonly input: Input };

export type ActOperation<Input extends object, Output, Value> = Operation<
  ComputerScope,
  Input,
  Output,
  ActRefusal,
  undefined,
  InputIntent<Input>,
  ActRefused | Acted<Value>
>;

const TAKEN_OVER: ActRefusal = {
  kind: 'taken-over',
  message:
    'A person holds the computer now. You can still read pages, take pictures and read files.',
};

const FILES_CHANGED = {
  kind: 'refused',
  reason: 'files-changed',
  message:
    'Files on the computer may have changed while the question was open, so nixie did nothing. Look at them, and ask again.',
  page: null,
} as const satisfies ActRefused;

// One act on the desktop, which nothing repeats. A refusal comes with the page as it now is when the
// act was decided on an older one.
export function buildActOperation<Input extends object, Output, Value>(
  files: ViewFiles,
  spec: ActSpec<Input, Output, Value>,
): ActOperation<Input, Output, Value> {
  const limitMs = spec.timeLimitMs ?? ACT_LIMIT_MS;

  return {
    description: spec.description,
    input: spec.input,
    output: spec.output,
    refusal: actRefusal,
    describeRefusal: (refusal) => refusal.message,
    recordsUse: ['computer.viewed', 'computer.opened', 'computer.files-changed'],
    ...(spec.effects === undefined ? {} : { effects: spec.effects }),
    ...(spec.pins === undefined ? {} : { pins: spec.pins }),
    content: spec.content ?? [],
    check: async (input, tx) => {
      const control = await readControl(tx);

      return control !== null && control.held_by !== null && spec.whileHeld === 'refused'
        ? refuse(TAKEN_OVER)
        : spec.check?.(input, tx);
    },
    impact: async (input, tx) => {
      const reach = await spec.reach(input, tx);
      const control = await readControl(tx);

      return {
        changesData: reach.changesData,
        undoable: false,
        widensAccess: false,
        destinations: [...new Set(reach.hosts)].map((id) => ({ kind: 'host' as const, id })),

        // An act through the last opening reaches no site of its own but the ones it names.
        contacts: spec.opens === 'own' ? 'any' : [],
        ...(reach.effects === undefined ? {} : { effects: reach.effects }),
        ...(control === null || spec.whileHeld === 'runs'
          ? {}
          : { uses: [{ type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id }] }),
      };
    },
    describe: spec.describe,
    apply: async (tx: ApplyTx<ComputerScope, InputIntent<Input>>, input) => {
      const by = pickActIntent(tx);
      const hasChanged = spec.checksFiles === true ? await readHasChanged(tx, by) : false;

      if (hasChanged) {
        return refuse({ kind: FILES_CHANGED.reason, message: FILES_CHANGED.message });
      }

      const desktop = await requireDesktop(tx);

      return tx.send({ ...by, desktopID: desktop.id, input });
    },
    send: {
      ...buildDeskSend(limitMs, limitMs + PAST_LIMIT_MS),
      intent: z.object({ ...actIntent, desktopID: z.string(), input: spec.input }),
      attempt: async (intent, context) => {
        const hasChanged =
          spec.checksFiles === true
            ? await context.read((tx) => readHasChanged(tx, intent))
            : false;

        return hasChanged ? FILES_CHANGED : spec.attempt(context, intent.input, intent);
      },
      record: async (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;

        const answer =
          sent === null ? undefined : await writeSent(tx, files, spec, { by: intent, sent });

        // An act that failed may have changed some all the same.
        if (spec.changesFiles === true) {
          await writeFilesChanged(tx);
        }

        return answer;
      },
    },
  };
}

// Whether a download, a write, a command or a take-over came between the ask and its approval.
async function readHasChanged(tx: ReadTx<ComputerScope>, by: ActIntent): Promise<boolean> {
  const control = await readControl(tx);

  return by.approvedSinceSeq !== null && (control?.files_changed_seq ?? 0) > by.approvedSinceSeq;
}

interface SentAct<Input, Value> {
  readonly by: InputIntent<Input>;
  readonly sent: ActRefused | Acted<Value>;
}

async function writeSent<Input extends object, Output, Value>(
  tx: WriteTx<ComputerScope>,
  files: ViewFiles,
  spec: ActSpec<Input, Output, Value>,
  act: SentAct<Input, Value>,
) {
  const by = act.by;
  const sent = act.sent;

  if (sent.kind === 'acted') {
    const output = await spec.write(tx, { by, input: by.input, value: sent.value });

    return done(output);
  }

  const view =
    sent.page === null
      ? null
      : await writePage(tx, files, { by, read: sent.page, as: 'controls', showsPicture: false });

  return refuse({
    kind: sent.reason,
    message: sent.message,
    ...(view === null ? {} : { view }),
  });
}
