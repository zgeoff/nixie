import type { Operation, ReadTx, SubjectRef } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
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
import { collectUnusedPrompts } from '../state/collect-unused-prompts.ts';
import { collectUsedOverrides } from '../state/collect-used-overrides.ts';
import { pickPromptName } from '../state/pick-prompt-name.ts';
import { readHeldPrompt } from '../state/read-held-prompt.ts';
import { readPromptVersion } from '../state/read-prompt-version.ts';
import type { HeldPrompt } from '../types.ts';
import { buildReadOutput } from './build-read-output.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { describeEdit } from './describe-edit.ts';
import type { ChangedText } from './describe-edit.ts';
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
      const issues = collectShapeIssues(input, parts.isOwner(tx.action.actor));

      if (issues.length > 0) {
        return issues;
      }

      const read = await readEdit(tx, parts, toEditRequest(input));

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

      return describeEdit({
        draft,
        version: held?.version ?? null,
        texts: collectTexts(parts, draft, held),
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

      for (const subject of collectChangedSubjects(draft, held)) {
        await tx.withdrawQuestions(subject);
      }

      const bodies = [
        ...parts
          .listHeld()
          .map((entry) => entry.body)
          .filter((entry) => pickPromptName(entry) !== draft.prompt),
        body,
      ];

      const missing = collectPromptsWithoutSafety(
        parts.registry,
        collectUsedOverrides(parts.registry, bodies),
      );

      const unused = collectUnusedPrompts(parts.registry, bodies);

      if (missing.length > 0) {
        tx.afterCommit(() => {
          parts.onSafetyMissing(missing);
        });
      }

      if (unused.length > 0) {
        tx.afterCommit(() => {
          parts.onUnused(unused);
        });
      }

      return done({ version: written.item.version, issues: [] });
    },
  };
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

// Each text that the edit changes: one, or every text of yours when it resets the whole prompt.
function collectTexts(
  parts: InstructionsParts,
  draft: PromptEditDraft,
  held: HeldPrompt | null,
): readonly ChangedText[] {
  const read = buildReadOutput(parts.registry, {
    prompt: draft.prompt,
    version: held?.version ?? null,
    body: held?.body ?? null,
  });

  if ('text' in read) {
    return [{ part: null, now: read.text === '' ? null : read.text, builtIn: null }];
  }

  return [...read.parts, { name: TEMPLATE_PART, ...read.template }]
    .filter((text) => (draft.part === null ? text.yours !== null : text.name === draft.part))
    .map((text) => ({
      part: text.name,
      now: text.yours ?? text.builtIn,
      builtIn: text.builtIn,
    }));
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

// The subjects of the cards that this edit leaves behind, a card to reset the whole prompt included.
function collectChangedSubjects(draft: PromptEditDraft, held: HeldPrompt | null) {
  const body = held?.body;

  const dropped =
    draft.part === null && body?.kind === 'override'
      ? [...Object.keys(body.parts), ...(body.template === null ? [] : [TEMPLATE_PART])]
      : [draft.part];

  return [...new Set([...dropped, null])].map((part) => toPartSubject(draft.prompt, part));
}
