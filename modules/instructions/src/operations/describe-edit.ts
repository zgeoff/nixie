import type { Description, DescriptionField } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { PERSONA_NAME, TEMPLATE_PART } from '../constants.ts';
import { describeEditRefusal } from '../edit/describe-edit-refusal.ts';
import type { PromptChange } from '../edit/types.ts';
import type { EditRefusal } from '../schema/constants.ts';
import type { PromptSafety } from '../types.ts';
import { describePrompt } from './describe-prompt.ts';
import type { PromptEditDraft } from './to-edit-request.ts';

export interface ShownEdit {
  readonly draft: PromptEditDraft;

  // The prompt's version now, which draws the card again after any change to it.
  readonly version: number | null;

  // The text in force, or null for a part that isn't there. An empty one shows no field.
  readonly now: string | null;
  readonly builtIn: string | null;
  readonly safety: PromptSafety | null;

  // Why the edit can't land as things are, or null when it can.
  readonly refusal: EditRefusal | null;
}

// The card says what happens to the text, and the user can change each box of new words.
export function describeEdit(shown: ShownEdit): Description {
  const draft = shown.draft;
  const refusal = shown.refusal;
  const target = formatTarget(draft);

  return {
    sentence: formatSentence(draft.change, target, shown.now),
    fields: [
      ...(draft.reason === null ? [] : [{ label: 'Why', value: draft.reason }]),
      ...(refusal === null
        ? []
        : [{ label: 'It can no longer be done', value: describeEditRefusal(refusal) }]),
      ...collectChangeFields(draft.change),
      ...(shown.now === null || shown.now === ''
        ? []
        : [
            {
              label: draft.change === 'reset' ? 'Text that goes' : 'The text now',
              value: shown.now,
            },
          ]),
      ...(draft.change === 'reset' && shown.builtIn !== null
        ? [{ label: 'Built-in text that comes back', value: shown.builtIn }]
        : []),
      ...collectSafetyFields(shown.safety),
    ],
    basis: String(shown.version),
  };
}

function formatTarget(draft: PromptEditDraft): string {
  const prompt = describePrompt(draft.prompt);

  if (draft.prompt === PERSONA_NAME) {
    return prompt;
  }

  return draft.part === TEMPLATE_PART
    ? `the layout of ${prompt}`
    : `"${draft.part ?? ''}" in ${prompt}`;
}

function formatSentence(change: PromptChange, target: string, now: string | null): string {
  if (change === 'reset') {
    return `Go back to the built-in text of ${target}`;
  }

  if (change.body !== undefined) {
    if (change.body.trim() === '') {
      return `Remove all the text of ${target}`;
    }

    return now === null || now === ''
      ? `Write the text of ${target}`
      : `Replace all the text of ${target}`;
  }

  const count = change.changes?.length ?? 0;
  const passages = `${String(count)} ${count === 1 ? 'passage' : 'passages'}`;

  if (count === 0) {
    return `Add to the end of ${target}`;
  }

  return change.append === undefined
    ? `Replace ${passages} in ${target}`
    : `Replace ${passages} in ${target}, and add to its end`;
}

function collectChangeFields(change: PromptChange): readonly DescriptionField[] {
  if (change === 'reset') {
    return [];
  }

  return [
    ...(change.body === undefined ? [] : [buildTextField('New text', change.body, ['body'])]),
    ...(change.changes ?? []).flatMap((wanted, index) => [
      { label: wanted.all === true ? 'Find, everywhere' : 'Find', value: wanted.find },
      buildTextField('Replace it with', wanted.replace, ['changes', index, 'replace']),
    ]),
    ...(change.append === undefined
      ? []
      : [buildTextField('Text to add', change.append, ['append'])]),
  ];
}

function buildTextField(
  label: string,
  value: string,
  path: readonly (string | number)[],
): DescriptionField {
  return { label, value, edit: { path, kind: 'text' } };
}

function collectSafetyFields(safety: PromptSafety | null): readonly DescriptionField[] {
  return match(safety)
    .with('left-out', () => [
      { label: 'Safety', value: 'With this change, the prompt leaves out the safety part.' },
    ])
    .with('replaced', () => [
      { label: 'Safety', value: 'With this change, other words stand in for the safety part.' },
    ])
    .with('built-in', null, () => [])
    .exhaustive();
}
