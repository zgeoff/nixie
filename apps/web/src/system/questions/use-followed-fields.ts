import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { runRead } from '../act/run-read.ts';
import { useReadAct } from '../act/use-read-act.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { applyEdits } from './apply-edits.ts';
import type { FieldChange } from './collect-edits.ts';
import { pickDrawingVersion } from './pick-drawing-version.ts';
import type { Question, QuestionField } from './types.ts';
import { useSettledText } from './use-settled-text.ts';

export interface FollowedFieldsOptions {
  readonly question: Question;
  readonly fields: readonly QuestionField[];
  readonly edits: readonly FieldChange[];

  // the private words of the action, once the user opened them
  readonly opened: OutputOf<'kernel.result'> | null;
}

export interface FollowedFields {
  readonly fields: readonly QuestionField[];

  // whether the card can't say yet what the edits do, so an approval waits
  readonly isBehind: boolean;

  // whether nixie could not say it
  readonly isFailed: boolean;
}

const WAIT_MS = 300;

// The lines of a card while the user edits it. nixie draws a card from the words the action came
// with, so a line that says what those words do is read again for the words as the user changed them.
export function useFollowedFields(options: FollowedFieldsOptions): FollowedFields {
  const question = options.question;
  const edits = options.edits;
  const nixie = useNixieClient();
  const readAct = useReadAct();
  const modules = useWebModules();

  const line = modules.find(
    (module) => module.followedLine?.operation === question.operation,
  )?.followedLine;

  const text = JSON.stringify(edits);
  const settled = useSettledText(text, WAIT_MS);
  const isFollowing = line !== undefined && edits.length > 0;

  const read = useQuery({
    queryKey: ['followed-line', question.id, pickDrawingVersion(question), settled],
    queryFn: async (): Promise<string | null> => {
      const held =
        options.opened === null
          ? runRead(nixie, 'kernel.result', { actionID: question.actionID })
          : Promise.resolve(options.opened);

      const action = await held;

      if (line === undefined || action.input.kind !== 'present') {
        throw new Error('nixie holds no words of this action to check');
      }

      return line.readLine(applyEdits(action.input.value, edits), readAct);
    },
    enabled: isFollowing && text === settled,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });

  if (!isFollowing) {
    return { fields: options.fields, isBehind: false, isFailed: false };
  }

  const said = text === settled ? read.data : undefined;
  const isFailed = text === settled && read.isError;
  const others = options.fields.filter((field) => field.label !== line.label);

  if (said === undefined) {
    const value = isFailed ? 'Not checked' : 'nixie is checking your change…';

    return { fields: [...others, { label: line.label, value }], isBehind: true, isFailed };
  }

  return {
    fields: said === null ? others : [...others, { label: line.label, value: said }],
    isBehind: false,
    isFailed: false,
  };
}
