import { invalid } from '@heynixie/kernel';
import type { TextEdit } from '@heynixie/text-edit';
import { applyTextEdit } from '@heynixie/text-edit';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { MAX_PROMPT_CHARACTERS, TEMPLATE_PART } from '../constants.ts';
import { normalizeInstructions } from '../definitions/normalize-instructions.ts';
import { collectOverrideIssues } from '../prompt/collect-override-issues.ts';
import { collectSafetyWords } from '../prompt/collect-safety-words.ts';
import { findPromptShape } from '../prompt/find-prompt-shape.ts';
import { isAgentPrompt } from '../prompt/is-agent-prompt.ts';
import { pickPromptSafety } from '../prompt/pick-prompt-safety.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptOverride, PromptRegistry, PromptSafety, PromptShape } from '../types.ts';
import type { PromptEdit, PromptEditBase, PromptEditRefusal, PromptEditRequest } from './types.ts';

// The whole stored body after the edit of one text. The checks run on the same words that are stored,
// so the request comes with its words normalized.
export function buildPromptEdit(
  registry: PromptRegistry,
  request: PromptEditRequest,
  base: PromptEditBase,
): PromptEdit {
  return isAgentPrompt(request.prompt)
    ? buildPersonaEdit(request, base)
    : buildOverrideEdit(registry, request, base);
}

function buildPersonaEdit(request: PromptEditRequest, base: PromptEditBase): PromptEdit {
  const change = request.change === 'reset' ? { body: '' } : request.change;
  const now = pickPersonaText(base.now?.body ?? null);

  if (
    change.body !== undefined &&
    (base.read === 'unknown' || pickPersonaText(base.read) !== now)
  ) {
    return refuse({ kind: 'stale', current: base.now?.version ?? null });
  }

  const edited = buildEditedText(now, change);

  return edited.kind === 'refused'
    ? edited
    : {
        kind: 'edited',
        body: { kind: 'persona', text: edited.text },
        safety: null,
      };
}

function pickPersonaText(body: PromptBody | null): string {
  return body?.kind === 'persona' ? body.text : '';
}

interface RefusedEdit {
  readonly kind: 'refused';
  readonly refusal: PromptEditRefusal;
}

function refuse(refusal: PromptEditRefusal): RefusedEdit {
  return { kind: 'refused', refusal };
}

type EditedText = { readonly kind: 'edited'; readonly text: string } | RefusedEdit;

function buildEditedText(text: string, edit: TextEdit): EditedText {
  const applied = applyTextEdit(text, edit, MAX_PROMPT_CHARACTERS);

  if (applied.kind === 'refused') {
    return match(applied.refusal)
      .with({ kind: 'body-and-changes' }, () => {
        throw new Error('the operation takes a body or changes, not both');
      })
      .otherwise((refusal) => refuse(refusal));
  }

  // Two joined texts can form one accented letter that neither held.
  const stored = trimLineBreaks(normalizeInstructions(applied.text));

  return stored === text ? refuse({ kind: 'unchanged' }) : { kind: 'edited', text: stored };
}

// An editor ends a file with a line break that the prompt's own layout never wants.
function trimLineBreaks(text: string): string {
  return text.replace(/\n+$/u, '');
}

const NO_OVERRIDE: PromptOverride = { parts: {}, template: null };

function buildOverrideEdit(
  registry: PromptRegistry,
  request: PromptEditRequest,
  base: PromptEditBase,
): PromptEdit {
  const prompt = request.prompt;
  const change = request.change;
  const part = request.part;

  if (part === null) {
    invariant(change === 'reset', 'the operation takes no other edit without a part');

    return buildWholeReset(registry, prompt, base);
  }

  const shape = findPromptShape(registry, prompt);
  const override = pickOverride(base.now?.body ?? null);
  const yours = pickOwnText(override, part);
  const builtIn = shape === null ? null : pickBuiltInText(shape, part);

  // A reset can still name what the prompt no longer has.
  if (builtIn === null && (change !== 'reset' || yours === null)) {
    return refuse({
      kind: 'issues',
      issues:
        shape === null
          ? collectOverrideIssues(registry, prompt, NO_OVERRIDE)
          : [invalid(['part'], formatMissingPart(prompt, shape))],
    });
  }

  if (
    (change === 'reset' || change.body !== undefined) &&
    (base.read === 'unknown' || pickOwnText(pickOverride(base.read), part) !== yours)
  ) {
    return refuse({ kind: 'stale', current: base.now?.version ?? null });
  }

  if (change === 'reset') {
    return yours === null
      ? refuse({ kind: 'unchanged' })
      : buildOverrideResult(registry, request, override, buildWithout(override, part));
  }

  const edited = buildEditedText(yours ?? builtIn ?? '', change);

  return edited.kind === 'refused'
    ? edited
    : buildOverrideResult(registry, request, override, buildWith(override, part, edited.text));
}

// Drops every text of yours. It takes a prompt that isn't here too, since nothing is left to refuse.
function buildWholeReset(
  registry: PromptRegistry,
  prompt: string,
  base: PromptEditBase,
): PromptEdit {
  const override = pickOverride(base.now?.body ?? null);

  if (base.read === 'unknown' || !hasSameTexts(pickOverride(base.read), override)) {
    return refuse({ kind: 'stale', current: base.now?.version ?? null });
  }

  if (hasSameTexts(override, NO_OVERRIDE)) {
    return refuse({ kind: 'unchanged' });
  }

  const shape = findPromptShape(registry, prompt);

  return {
    kind: 'edited',
    body: { kind: 'override', prompt, parts: {}, template: null },
    safety: shape === null ? null : pickPromptSafety(shape, null),
  };
}

function pickOverride(body: PromptBody | null): PromptOverride {
  return body?.kind === 'override' ? body : NO_OVERRIDE;
}

function hasSameTexts(one: PromptOverride, other: PromptOverride): boolean {
  const parts = Object.keys(one.parts);

  return (
    one.template === other.template &&
    parts.length === Object.keys(other.parts).length &&
    parts.every((part) => pickOwnText(one, part) === pickOwnText(other, part))
  );
}

function pickOwnText(override: PromptOverride, part: string): string | null {
  if (part === TEMPLATE_PART) {
    return override.template;
  }

  return Object.hasOwn(override.parts, part) ? (override.parts[part] ?? null) : null;
}

function pickBuiltInText(shape: PromptShape, part: string): string | null {
  if (part === TEMPLATE_PART) {
    return shape.template;
  }

  return Object.hasOwn(shape.parts, part) ? (shape.parts[part]?.text ?? null) : null;
}

function formatMissingPart(prompt: string, shape: PromptShape): string {
  return `the ${prompt} prompt has no such part; its parts are ${[...Object.keys(shape.parts), TEMPLATE_PART].join(', ')}`;
}

// Refused for any issue in the prompt that the edit makes, whoever brought it.
function buildOverrideResult(
  registry: PromptRegistry,
  request: PromptEditRequest,
  before: PromptOverride,
  after: PromptOverride,
): PromptEdit {
  const prompt = request.prompt;
  const shape = findPromptShape(registry, prompt);
  const issues = collectOverrideIssues(registry, prompt, after);

  if (issues.length > 0) {
    return refuse({ kind: 'issues', issues });
  }

  // An override with an issue isn't in use, so an edit that repairs it puts all its words in force.
  const inUse = collectOverrideIssues(registry, prompt, before).length > 0 ? NO_OVERRIDE : before;

  return {
    kind: 'edited',
    body: { kind: 'override', prompt, parts: after.parts, template: after.template },
    safety: shape === null ? null : pickSafetyChange(shape, request, inUse, after),
  };
}

// What the edit does to the safety part of the prompt in use. An edit says nothing of what an earlier
// one did.
function pickSafetyChange(
  shape: PromptShape,
  request: PromptEditRequest,
  before: PromptOverride,
  after: PromptOverride,
): PromptSafety | null {
  const safety = pickPromptSafety(shape, after);

  const isLeftOutAgain =
    safety === 'left-out' && request.part === TEMPLATE_PART && request.change !== 'reset';

  if (safety !== pickPromptSafety(shape, before) || isLeftOutAgain) {
    return safety;
  }

  const wordsBefore = collectSafetyWords(shape, before);
  const wordsAfter = collectSafetyWords(shape, after);

  const newWords = [...wordsAfter].flatMap(([part, words]) =>
    words !== null && wordsBefore.get(part) !== words ? [words] : [],
  );

  if (newWords.some((words) => words.trim() === '')) {
    return 'left-out';
  }

  if (newWords.length > 0) {
    return 'replaced';
  }

  return [...wordsBefore.keys()].some((part) => !wordsAfter.has(part)) ? 'left-out' : null;
}

function buildWithout(override: PromptOverride, part: string): PromptOverride {
  return part === TEMPLATE_PART
    ? { parts: override.parts, template: null }
    : {
        parts: Object.fromEntries(Object.entries(override.parts).filter(([name]) => name !== part)),
        template: override.template,
      };
}

function buildWith(override: PromptOverride, part: string, text: string): PromptOverride {
  return part === TEMPLATE_PART
    ? { parts: override.parts, template: text }
    : { parts: { ...override.parts, [part]: text }, template: override.template };
}
