import type { Operation, ReadTx, SubjectRef } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { findHiddenCharacter } from '@heynixie/text-edit';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { PERSONA_NAME, PROMPT_SUBJECT_TYPE, TEMPLATE_PART } from '../constants.ts';
import { buildPromptEdit } from '../edit/build-prompt-edit.ts';
import { describeEditRefusal } from '../edit/describe-edit-refusal.ts';
import type { EditedPromptBody, PromptEdit } from '../edit/types.ts';
import { collectPromptsWithoutSafety } from '../prompt/collect-prompts-without-safety.ts';
import { editInputSchema, editOutputSchema, editRefusalSchema } from '../schema/constants.ts';
import type { EditInput, EditRefusal } from '../schema/constants.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import { collectUsedOverrides } from '../state/collect-used-overrides.ts';
import { pickPromptName } from '../state/pick-prompt-name.ts';
import { readHeldPrompt } from '../state/read-held-prompt.ts';
import { readPromptVersion } from '../state/read-prompt-version.ts';
import type { HeldPrompt } from '../types.ts';
import { buildReadOutput } from './build-read-output.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { describeEdit } from './describe-edit.ts';
import { toEditRequest } from './to-edit-request.ts';
import type { PromptEditDraft } from './to-edit-request.ts';
import { toOutputIssue } from './to-output-issue.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

export function buildEdit(
  parts: InstructionsParts,
): Operation<InstructionsScope, EditInput, z.infer<typeof editOutputSchema>, EditRefusal> {
  return {
    toolName: 'instructions_edit',
    description: [
      'Edits one part of a prompt that says how you work, or your persona, and returns the new version.',
      'Use it for guidance that a skill or a memory cannot carry. For how you talk with {{ owner.name }}, edit the conversation part of session.',
      'Read the text and its version with instructions_read first.',
      'The change holds from the next turn on.',
      'Each text can hold up to 1,048,576 characters.',
    ].join(' '),
    input: editInputSchema,
    output: editOutputSchema,
    refusal: editRefusalSchema,
    describeRefusal: describeEditRefusal,
    content: ['body', 'changes', 'append', 'reason'],
    check: async (input, tx) => {
      const isOwner = parts.isOwner(tx.action.actor);
      const issues = collectShapeIssues(input, isOwner);

      if (issues.length > 0) {
        return issues;
      }

      const draft = toEditRequest(input);
      const codePoint = isOwner ? null : findHiddenCodePoint(draft);

      if (codePoint !== null) {
        return refuse({ kind: 'hidden-character', codePoint });
      }

      const read = await readEdit(tx, parts, draft);

      return read.edit.kind === 'refused' ? refuse(toEditRefusal(read.edit)) : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,

      // An edit that sets the whole text can't land once the part changed, so that change closes its card.
      ...(input.body === undefined && input.reset === undefined
        ? {}
        : { uses: [toPartSubject(input.prompt, input.part ?? null)] }),
    }),
    describe: async (input, tx) => {
      const draft = toEditRequest(input);

      const read = await readEdit(tx, parts, draft);

      const held = read.held;
      const edit = read.edit;
      const texts = findTexts(parts, draft, held);

      return describeEdit({
        draft,
        version: held?.version ?? null,
        now: texts?.now ?? null,
        builtIn: texts?.builtIn ?? null,
        safety: edit.kind === 'edited' ? edit.safety : null,
        refusal: edit.kind === 'refused' ? toEditRefusal(edit) : null,
      });
    },
    apply: async (tx, input) => {
      const draft = toEditRequest(input);

      const read = await readEdit(tx, parts, draft);

      const held = read.held;
      const edit = read.edit;

      if (edit.kind === 'refused') {
        return refuse(toEditRefusal(edit));
      }

      const body = toStoredBody(edit.body, draft.reason);

      const written =
        held === null
          ? await parts.versions.write(tx, body)
          : await parts.versions.edit(tx, toSubject(held), { base: held.version, body });

      if (written.kind !== 'applied') {
        return refuse({
          kind: 'damaged',
          detail: written.kind === 'damaged' ? written.detail : written.kind,
        });
      }

      await tx.withdrawQuestions(toPartSubject(draft.prompt, draft.part));

      const missing = collectPromptsWithoutSafety(
        parts.registry,
        collectUsedOverrides(parts.registry, [
          ...parts
            .listHeld()
            .map((entry) => entry.body)
            .filter((entry) => pickPromptName(entry) !== draft.prompt),
          body,
        ]),
      );

      if (missing.length > 0) {
        tx.afterCommit(() => {
          parts.onSafetyMissing(missing);
        });
      }

      return done({
        version: written.item.version,
        issues: edit.issues.map((issue) => toOutputIssue(issue)),
      });
    },
  };
}

const HALF_CHARACTER = /\p{Surrogate}/u;

// The first character of an edit that its card shows as nothing, or turned around, so nobody approves
// it unseen. Half of a character counts too, because two changes can join halves into a hidden one.
function findHiddenCodePoint(draft: PromptEditDraft): string | null {
  const change = draft.change;

  const words =
    change === 'reset'
      ? []
      : [
          change.body ?? '',
          change.append ?? '',
          ...(change.changes ?? []).map((entry) => entry.replace),
        ];

  const found = change === 'reset' ? [] : (change.changes ?? []).map((entry) => entry.find);
  const [half] = [...found, ...words].flatMap((text) => HALF_CHARACTER.exec(text) ?? []);

  if (half !== undefined) {
    return `U+${(half.codePointAt(0) ?? 0).toString(16).toUpperCase()}`;
  }

  const hidden = [...words, draft.reason ?? ''].flatMap((text) => findHiddenCharacter(text) ?? []);

  return hidden[0]?.codePoint ?? null;
}

interface EditRead {
  readonly held: HeldPrompt | null;
  readonly edit: PromptEdit;
}

async function readEdit(
  tx: ReadTx<InstructionsScope>,
  parts: InstructionsParts,
  draft: PromptEditDraft,
): Promise<EditRead> {
  const held = await readHeldPrompt(tx, parts, draft.prompt);

  const read =
    held === null || draft.version === null
      ? null
      : await readPromptVersion(tx, parts, held, draft.version);

  const edit = buildPromptEdit(parts.registry, draft, {
    now: held,
    read: draft.version !== null && read === null ? 'unknown' : read,
  });

  return { held, edit };
}

function toEditRefusal(edit: Extract<PromptEdit, { kind: 'refused' }>): EditRefusal {
  return match(edit.refusal)
    .returnType<EditRefusal>()
    .with({ kind: 'issues' }, (refusal) => ({
      kind: 'issues',
      issues: refusal.issues.map((issue) => toOutputIssue(issue)),
    }))
    .otherwise((refusal) => refusal);
}

// One text of the persona or a prompt. No event names it, so only the cards that wait use it.
function toPartSubject(prompt: string, part: string | null) {
  return {
    type: PROMPT_SUBJECT_TYPE,
    id: prompt === PERSONA_NAME ? PERSONA_NAME : `${prompt}/${part ?? ''}`,
  } as const;
}

function findTexts(parts: InstructionsParts, draft: PromptEditDraft, held: HeldPrompt | null) {
  const read = buildReadOutput(parts.registry, {
    prompt: draft.prompt,
    version: held?.version ?? null,
    body: held?.body ?? null,
  });

  if ('text' in read) {
    return { now: read.text === '' ? null : read.text, builtIn: null };
  }

  const text =
    draft.part === TEMPLATE_PART
      ? read.template
      : read.parts.find((entry) => entry.name === draft.part);

  return text === undefined ? null : { now: text.yours ?? text.builtIn, builtIn: text.builtIn };
}

function toStoredBody(body: EditedPromptBody, reason: string | null): PromptBody {
  return body.kind === 'persona'
    ? { kind: 'persona', text: body.text, reason }
    : {
        kind: 'override',
        prompt: body.prompt,
        parts: { ...body.parts },
        template: body.template,
        reason,
      };
}

function toSubject(held: HeldPrompt): SubjectRef & { readonly type: 'instructions.prompt' } {
  return { type: PROMPT_SUBJECT_TYPE, id: held.itemID };
}
