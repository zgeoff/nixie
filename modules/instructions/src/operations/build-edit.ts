import type { Operation, SubjectRef } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { INSTRUCTIONS_NAME, PROMPT_SUBJECT_TYPE, TEMPLATE_PART } from '../constants.ts';
import { describeEditRefusal } from '../edit/describe-edit-refusal.ts';
import type { EditedPromptBody, PromptEdit } from '../edit/types.ts';
import { collectPromptsWithoutSafety } from '../prompt/collect-prompts-without-safety.ts';
import { isAgentPrompt } from '../prompt/is-agent-prompt.ts';
import { editInputSchema, editOutputSchema, editRefusalSchema } from '../schema/constants.ts';
import type { EditInput, EditRefusal } from '../schema/constants.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import { collectUnusedPrompts } from '../state/collect-unused-prompts.ts';
import { collectUsedOverrides } from '../state/collect-used-overrides.ts';
import { pickPromptName } from '../state/pick-prompt-name.ts';
import type { HeldPrompt, PromptTarget } from '../types.ts';
import { buildReadOutput } from './build-read-output.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { describeEdit } from './describe-edit.ts';
import type { ChangedText } from './describe-edit.ts';
import { readEdit } from './read-edit.ts';
import { readPromptTarget } from './read-prompt-target.ts';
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
      'Edits a shared prompt or one agent’s persona or instructions and returns the new version.',
      'Use it for guidance that applies each turn. Use instructions_render to see a draft in context before saving it.',
      'Read the text and its version with instructions_read first.',
      'The change holds from the next turn on.',
      'Each text can hold up to 1,048,576 characters.',
    ].join(' '),
    input: editInputSchema.extend({
      prompt: parts.promptField,
      agentID: parts.agentIDField.exactOptional(),
    }),
    output: editOutputSchema,
    refusal: editRefusalSchema,
    describeRefusal: describeEditRefusal,
    content: ['body', 'changes', 'append', 'reason'],

    // "Always allow" covers later edits, whichever part they change.
    pins: 'any',
    check: async (input, tx) => {
      const issues = collectShapeIssues(
        input,
        parts.isOwner(tx.action.actor),
        parts.threads !== undefined,
      );

      if (issues.length > 0) {
        return issues;
      }

      const target = await readPromptTarget(tx, parts, input, tx.action);

      if (target === null) {
        return refuse(unavailableTarget(input.prompt));
      }

      const read = await readEdit(tx, parts, toEditRequest(input), target);

      return read.edit.kind === 'refused' ? refuse(toEditRefusal(read.edit)) : undefined;
    },
    impact: async (input, tx) => {
      const target = await readPromptTarget(tx, parts, input, tx.action);

      const agentType = parts.threads?.subjects.agent;

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: false,
        ...(target === null
          ? {}
          : {
              uses: [
                toPartSubject(input.prompt, input.part ?? null, target.agentID),
                ...(target.profile === null || agentType === undefined
                  ? []
                  : [{ type: agentType, id: target.profile.agentID }]),
              ],
            }),
      };
    },
    describe: async (input, tx, caller) => {
      const draft = toEditRequest(input);

      const target = await readPromptTarget(tx, parts, input, caller ?? null);

      if (target === null) {
        return describeEdit({
          draft,
          version: null,
          texts: [],
          safety: null,
          refusal: null,
          agent: null,
        });
      }

      const read = await readEdit(tx, parts, draft, target);

      const held = read.held;
      const edit = read.edit;

      return describeEdit({
        draft,
        agent: target.profile,
        version: held?.version ?? null,
        texts: collectTexts(parts, draft, held, target.fallback),
        safety: edit.kind === 'edited' ? edit.safety : null,
        refusal: edit.kind === 'refused' ? toEditRefusal(edit) : null,
      });
    },
    apply: async (tx, input) => {
      const draft = toEditRequest(input);

      const target = await readPromptTarget(tx, parts, input, tx.action);

      if (target === null) {
        return refuse(unavailableTarget(input.prompt));
      }

      const read = await readEdit(tx, parts, draft, target);

      const held = read.held;
      const edit = read.edit;

      if (edit.kind === 'refused') {
        return refuse(toEditRefusal(edit));
      }

      const body = toStoredBody(edit.body, draft.reason, target);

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

      for (const subject of collectChangedSubjects(draft, held, target)) {
        await tx.withdrawQuestions(subject, isVersionBoundEdit);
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

function unavailableTarget(prompt: string): EditRefusal {
  const message = isAgentPrompt(prompt)
    ? 'choose an available agent for this prompt'
    : 'leave agentID out for a shared prompt';

  return { kind: 'issues', issues: [toOutputIssue(invalid('agentID', message))] };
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

// The part named by policy and by any approval card for this text.
function toPartSubject(prompt: string, part: string | null, agentID: string | null) {
  const local = isAgentPrompt(prompt) ? prompt : `${prompt}/${part ?? ''}`;

  return {
    type: PROMPT_SUBJECT_TYPE,
    id: agentID === null ? local : JSON.stringify([local, agentID]),
  } as const;
}

// Each text that the edit changes: one, or every text of yours when it resets the whole prompt.
function collectTexts(
  parts: InstructionsParts,
  draft: PromptEditDraft,
  held: HeldPrompt | null,
  fallback: PromptBody | null,
): readonly ChangedText[] {
  const read = buildReadOutput(parts.registry, {
    prompt: draft.prompt,
    version: held?.version ?? null,
    body: held?.body ?? fallback,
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

function toStoredBody(
  body: EditedPromptBody,
  reason: string | null,
  target: PromptTarget,
): PromptBody {
  return body.kind === 'persona'
    ? {
        kind: 'persona',
        text: body.text,
        reason,
        ...(target.agentID === null ? {} : { agentID: target.agentID }),
        ...(target.prompt === INSTRUCTIONS_NAME ? { field: INSTRUCTIONS_NAME } : {}),
      }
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
function collectChangedSubjects(
  draft: PromptEditDraft,
  held: HeldPrompt | null,
  target: PromptTarget,
) {
  const body = held?.body;

  const dropped =
    draft.part === null && body?.kind === 'override'
      ? [...Object.keys(body.parts), ...(body.template === null ? [] : [TEMPLATE_PART])]
      : [draft.part];

  return [...new Set([...dropped, null])].map((part) =>
    toPartSubject(draft.prompt, part, target.agentID),
  );
}

function isVersionBoundEdit(operation: string, input: unknown): boolean {
  if (operation !== 'instructions.edit') {
    return false;
  }

  const edit = editInputSchema.safeParse(input);

  return edit.success && (edit.data.body !== undefined || edit.data.reset === true);
}
