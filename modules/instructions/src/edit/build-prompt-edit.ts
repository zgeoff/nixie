import { invalid } from '@heynixie/kernel';
import type { TextEdit } from '@heynixie/text-edit';
import { applyTextEdit } from '@heynixie/text-edit';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { MAX_PROMPT_CHARACTERS, PERSONA_NAME, TEMPLATE_PART } from '../constants.ts';
import { normalizeInstructions } from '../definitions/normalize-instructions.ts';
import { collectOverrideIssues } from '../prompt/collect-override-issues.ts';
import { findPromptShape } from '../prompt/find-prompt-shape.ts';
import { pickPromptSafety } from '../prompt/pick-prompt-safety.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptOverride, PromptRegistry, PromptShape } from '../types.ts';
import type { PromptEdit, PromptEditBase, PromptEditRefusal, PromptEditRequest } from './types.ts';

// The whole stored body after the edit of one text. The checks run on the same words that are stored,
// so the request comes with its words normalized.
export function buildPromptEdit(
  registry: PromptRegistry,
  request: PromptEditRequest,
  base: PromptEditBase,
): PromptEdit {
  return request.prompt === PERSONA_NAME
    ? buildPersonaEdit(request, base)
    : buildOverrideEdit(registry, request, base);
}

function buildPersonaEdit(request: PromptEditRequest, base: PromptEditBase): PromptEdit {
  const change = request.change;

  invariant(change !== 'reset', 'the operation takes no reset of the persona');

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
        issues: [],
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

  if (stored.length > MAX_PROMPT_CHARACTERS) {
    return refuse({ kind: 'too-long' });
  }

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
  const part = request.part ?? '';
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
      : buildOverrideResult(registry, prompt, override, buildWithout(override, part));
  }

  const edited = buildEditedText(yours ?? builtIn ?? '', change);

  return edited.kind === 'refused'
    ? edited
    : buildOverrideResult(registry, prompt, override, buildWith(override, part, edited.text));
}

function pickOverride(body: PromptBody | null): PromptOverride {
  return body?.kind === 'override' ? body : NO_OVERRIDE;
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

// Refused for an issue that the edit brings, and never for one that was there.
function buildOverrideResult(
  registry: PromptRegistry,
  prompt: string,
  before: PromptOverride,
  after: PromptOverride,
): PromptEdit {
  const shape = findPromptShape(registry, prompt);
  const issues = collectOverrideIssues(registry, prompt, after);

  const had = new Set(
    collectOverrideIssues(registry, prompt, before).map((issue) => JSON.stringify(issue)),
  );

  const brought = issues.filter((issue) => !had.has(JSON.stringify(issue)));

  return brought.length > 0
    ? refuse({ kind: 'issues', issues: brought })
    : {
        kind: 'edited',
        body: { kind: 'override', prompt, parts: after.parts, template: after.template },
        issues,
        safety: shape === null ? null : pickPromptSafety(shape, after),
      };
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
