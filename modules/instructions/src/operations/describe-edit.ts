import type { Description, DescriptionField } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { PERSONA_NAME, TEMPLATE_PART } from '../constants.ts';
import { describeEditRefusal } from '../edit/describe-edit-refusal.ts';
import type { PromptChange } from '../edit/types.ts';
import type { EditRefusal } from '../schema/constants.ts';
import type { PromptSafety } from '../types.ts';
import { describePrompt } from './describe-prompt.ts';
import type { PromptEditDraft } from './to-edit-request.ts';

export interface ChangedText {
  // null for the persona, which has no parts
  readonly part: string | null;

  // The text in force, or null when there is none. An empty one shows no field.
  readonly now: string | null;

  // null for a part that the prompt no longer has, and for the persona
  readonly builtIn: string | null;
}

export interface ShownEdit {
  readonly draft: PromptEditDraft;

  // The prompt's version now, which draws the card again after any change to it.
  readonly version: number | null;

  // One text, or every text of yours when the edit resets the whole prompt.
  readonly texts: readonly ChangedText[];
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
    sentence: formatSentence(draft.change, target, shown.texts),
    fields: [
      ...(draft.reason === null ? [] : [{ label: 'Why', value: draft.reason }]),
      ...(refusal === null
        ? []
        : [{ label: 'It can no longer be done', value: describeEditRefusal(refusal) }]),
      ...collectChangeFields(draft.change),
      ...shown.texts.flatMap((text) => collectTextFields(draft, text)),
      ...collectSafetyFields(shown.safety),
    ],
    basis: String(shown.version),
  };
}

function formatTarget(draft: PromptEditDraft): string {
  const prompt = describePrompt(draft.prompt);

  if (draft.part === null) {
    return draft.prompt === PERSONA_NAME ? prompt : `all of ${prompt}`;
  }

  return `${formatPart(draft.part)} ${draft.part === TEMPLATE_PART ? 'of' : 'in'} ${prompt}`;
}

function formatPart(part: string): string {
  return part === TEMPLATE_PART ? 'the layout' : `"${part}"`;
}

function formatSentence(
  change: PromptChange,
  target: string,
  texts: readonly ChangedText[],
): string {
  if (change === 'reset') {
    return texts.length > 0 && texts.every((text) => text.builtIn === null)
      ? `Take out your text of ${target}`
      : `Go back to the built-in text of ${target}`;
  }

  const now = texts[0]?.now ?? null;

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

function collectTextFields(draft: PromptEditDraft, text: ChangedText): readonly DescriptionField[] {
  const isReset = draft.change === 'reset';

  // A reset of the whole prompt shows several texts, so each says which part it is.
  const place = draft.part === null && text.part !== null ? `, ${formatPart(text.part)}` : '';

  return [
    ...(text.now === null || text.now === ''
      ? []
      : [{ label: `${isReset ? 'Text that goes' : 'The text now'}${place}`, value: text.now }]),
    ...(isReset && text.builtIn !== null
      ? [{ label: `Built-in text that comes back${place}`, value: text.builtIn }]
      : []),
  ];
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
