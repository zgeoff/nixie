import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { runRead } from '../act/run-read.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { FieldChange } from './collect-edits.ts';
import type { InputRead, KeptTicks, ListTicks } from './collect-list-ticks.ts';
import { collectListTicks } from './collect-list-ticks.ts';
import type { Question, QuestionField } from './types.ts';

export interface ListTicksOptions {
  readonly question: Question;
  readonly fields: readonly QuestionField[];

  // whether the page may read the input now. An answer on its way changes the input under the card.
  readonly isReading: boolean;
}

export interface CardListTicks {
  // the ticks of each list on the card, by its field's key
  readonly ticks: ReadonlyMap<string, ListTicks>;
  readonly edits: readonly FieldChange[];

  // how many items you took out, in every list together
  readonly offCount: number;

  // whether a list has no item left, or can't tell yet which items you took out
  readonly isUnsendable: boolean;
  readonly update: (key: string, index: number, isOn: boolean) => void;

  // the lines you kept of each list when you last answered, by its field's key
  readonly answered: ReadonlyMap<string, string>;
  readonly keepAnswered: () => void;
}

// The items of a card's lists that you keep or take out. The items come from the action's own input,
// because the card shows them only in words.
export function useListTicks(options: ListTicksOptions): CardListTicks {
  const nixie = useNixieClient();
  const question = options.question;
  const [kept, setKept] = useState<ReadonlyMap<string, KeptTicks>>(new Map());
  const [answered, setAnswered] = useState<ReadonlyMap<string, string>>(new Map());

  const takesEdits = question.choices.some(
    (choice) => choice.choice === 'approve' && choice.takesEdits === true,
  );

  const hasList = options.fields.some((field) => 'edit' in field && field.edit?.kind === 'list');
  const input = { actionID: question.actionID };
  const version = question.description.kind === 'drawn' ? question.description.version : null;

  const read = useQuery({
    // a new drawing can come from a new input, so it never goes with the input of the last one
    queryKey: [...buildOperationKey('kernel.result'), input, version],
    queryFn: () => runRead(nixie, 'kernel.result', input),
    enabled: options.isReading && takesEdits && hasList,
    gcTime: 0,
  });

  const inputRead = pickInputRead(
    takesEdits && !(read.isError && read.data === undefined),
    read.data,
  );

  const ticks = collectListTicks(options.fields, inputRead, kept);
  const lists = [...ticks.values()];

  return {
    answered,
    keepAnswered: () => {
      setAnswered(
        new Map(
          [...ticks].map(([key, list]) => [
            key,
            list.lines.filter((_, index) => !list.off.has(index)).join('\n'),
          ]),
        ),
      );
    },
    ticks,
    edits: lists.flatMap((list) =>
      list.items === null || list.off.size === 0
        ? []
        : [{ path: [...list.path], value: list.items.filter((_, index) => !list.off.has(index)) }],
    ),
    offCount: lists.reduce((count, list) => count + list.off.size, 0),
    isUnsendable: lists.some(
      (list) => list.off.size > 0 && (list.items === null || list.off.size === list.lines.length),
    ),
    update: (key, index, isOn) => {
      const list = ticks.get(key);

      if (list === undefined || list.items === null) {
        return;
      }

      const others = [...list.off].filter((other) => other !== index);
      const next = isOn ? others : [...others, index];

      setKept(new Map(kept).set(key, { items: list.items, off: new Set(next) }));
    },
  };
}

interface ActionInput {
  readonly kind: string;
  readonly value?: unknown;
}

function pickInputRead(
  isReadable: boolean,
  read: { readonly input: ActionInput } | undefined,
): InputRead {
  if (!isReadable) {
    return { kind: 'none' };
  }

  if (read === undefined) {
    return { kind: 'loading' };
  }

  return read.input.kind === 'present'
    ? { kind: 'read', input: read.input.value }
    : { kind: 'none' };
}
