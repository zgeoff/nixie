import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { INSTRUCTIONS_NAME, PERSONA_NAME } from '../constants.ts';
import { describeEditRefusal } from '../edit/describe-edit-refusal.ts';
import { renderThreadPrompt } from '../prompt/render-thread-prompt.ts';
import type { RenderInput, RenderedThreadPrompt } from '../schema/render/constants.ts';
import { buildPromptTarget } from '../state/build-prompt-target.ts';
import { readPinnedPromptTexts } from '../state/read-pinned-prompt-texts.ts';
import { readThreadPromptTexts } from '../state/read-thread-prompt-texts.ts';
import type { HeldPrompt } from '../types.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { readEdit } from './read-edit.ts';
import { toEditRequest } from './to-edit-request.ts';
import { toOutputIssue } from './to-output-issue.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

interface RenderSelection {
  readonly input: RenderInput;
  readonly asker: ActionOrigin;
  readonly versions?: RenderedThreadPrompt['versions'];
}

interface PreviewDraft {
  readonly prompt: string;
  readonly part: string | null;
}

export async function readRenderedPrompt(
  tx: ReadTx<InstructionsScope>,
  parts: InstructionsParts,
  selection: RenderSelection,
) {
  const input = selection.input;

  const facts = await parts.threads.readSelection(tx.wired, selection.asker, {
    agentID: input.agentID,
    threadID: input.threadID ?? null,
  });

  if (
    facts === null ||
    facts.profile.agentID !== input.agentID ||
    facts.thread?.id !== input.threadID
  ) {
    return refuse({
      kind: 'unavailable' as const,
      message: 'Choose an agent you can read and a thread where that agent takes part.',
    });
  }

  const stored =
    selection.versions === undefined
      ? await readThreadPromptTexts(tx, parts, facts.profile)
      : await readPinnedPromptTexts(tx, parts, selection.versions);

  if (stored === null) {
    return refuse({
      kind: 'unavailable' as const,
      message: 'A saved prompt version is unavailable.',
    });
  }

  const selected = { registry: parts.registry, placements: parts.placements, facts, stored };

  const historicalWarnings =
    selection.versions === undefined ? collectHistoricalWarnings(parts) : [];

  const renderPreview = (texts: typeof stored, draft?: PreviewDraft) => {
    const rendered = renderThreadPrompt({
      ...selected,
      stored: texts,
      ...(draft === undefined ? {} : { draft }),
    });

    return done({ ...rendered, warnings: [...rendered.warnings, ...historicalWarnings] });
  };

  if (input.draft === undefined) {
    return renderPreview(stored);
  }

  const draft =
    'instructions' in input.draft
      ? { prompt: INSTRUCTIONS_NAME, version: input.draft.version, body: input.draft.instructions }
      : input.draft;

  const prompt = draft.prompt;

  if (prompt !== 'shared' && prompt !== PERSONA_NAME && prompt !== INSTRUCTIONS_NAME) {
    return refuse({
      kind: 'draft' as const,
      message: 'Preview an edit to shared, persona or instructions.',
    });
  }

  const issues = collectShapeIssues(draft, true);

  if (issues.length > 0) {
    return refuse({
      kind: 'draft' as const,
      message: issues.map((issue) => toOutputIssue(issue).message).join('\n'),
    });
  }

  const profile = prompt === 'shared' ? null : facts.profile;
  const target = buildPromptTarget(prompt, profile);
  const request = toEditRequest(draft);

  const read = await readEdit(tx, parts, request, target);

  if (read.edit.kind === 'refused') {
    const failure = read.edit.refusal;

    return match(failure)
      .with({ kind: 'unchanged' }, () => renderPreview(stored))
      .with({ kind: 'issues' }, () =>
        refuse({
          kind: 'unknown-name' as const,
          message:
            'The draft names a part or value this prompt does not accept. Check the names from instructions_read.',
        }),
      )
      .with({ kind: 'stale' }, (stale) =>
        refuse({ kind: 'stale' as const, message: describeEditRefusal(stale) }),
      )
      .otherwise((other) =>
        refuse({ kind: 'draft' as const, message: describeEditRefusal(other) }),
      );
  }

  const held: HeldPrompt = {
    itemID: read.held?.itemID ?? '',
    version: read.held?.version ?? 0,
    body: { ...read.edit.body, reason: null },
  };

  return renderPreview({ ...stored, [prompt]: held }, { prompt, part: request.part });
}

function collectHistoricalWarnings(parts: InstructionsParts): readonly string[] {
  return parts.listHeld().flatMap((held) => {
    const body = held.body;

    if (
      body.kind !== 'override' ||
      (body.template === null && Object.keys(body.parts).length === 0)
    ) {
      return [];
    }

    if (body.prompt === 'session') {
      return [
        'Your old conversation prompt edits are in The conversation in Instructions. New turns use the thread prompt.',
      ];
    }

    return body.prompt === 'task'
      ? [
          'Your old task prompt edits are in Tasks in Instructions. New turns use the thread prompt and the agent’s own persona.',
        ]
      : [];
  });
}
