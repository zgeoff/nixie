import { INSTRUCTIONS_NAME, PERSONA_NAME, SAFETY_PART, TEMPLATE_PART } from '../constants.ts';
import { describeSafety } from '../operations/describe-safety.ts';
import type { RenderedThreadPrompt } from '../schema/render/constants.ts';
import type {
  FeaturePart,
  HeldPrompt,
  PromptOverride,
  PromptRegistry,
  ThreadPromptFacts,
  ThreadPromptTexts,
} from '../types.ts';
import { collectOverrideIssues } from './collect-override-issues.ts';
import { TEMPLATE_PATH_PATTERN } from './constants.ts';
import { fillTemplate } from './fill-template.ts';
import { pickPromptSafety } from './pick-prompt-safety.ts';
import { renderAgentIdentity } from './render-agent-identity.ts';
import { sharedPrompt } from './shared-prompt.ts';

interface ThreadPromptRequest {
  readonly registry: PromptRegistry;
  readonly facts: ThreadPromptFacts;
  readonly stored: ThreadPromptTexts;
  readonly placements: Readonly<Record<string, FeaturePart>>;
  readonly draft?: { readonly prompt: string; readonly part: string | null };
}

export function renderThreadPrompt(request: ThreadPromptRequest): RenderedThreadPrompt {
  const facts = request.facts;
  const stored = request.stored;
  const body = stored.shared?.body;
  const override = body?.kind === 'override' ? body : undefined;

  const sharedIsValid =
    override === undefined ||
    collectOverrideIssues(request.registry, 'shared', override).length === 0;

  const owner = new Map([['owner.name', facts.owner.name]]);

  const active = sharedIsValid ? override : undefined;
  const shared = collectSharedParts(request, owner, active);
  const thread = collectThreadParts(facts, request.placements, owner);
  const safetyPosition = shared.findIndex((part) => part.id === `shared.${SAFETY_PART}`);
  const split = safetyPosition === -1 ? shared.length : safetyPosition;
  const safety = pickPromptSafety(sharedPrompt, active ?? null);
  const warning = safety === 'built-in' ? null : describeSafety(safety);

  const parts = addSpacing([
    shared.slice(0, split),
    ...collectAgentParts(request).map((part) => [part]),
    ...thread.map((part) => [part]),
    shared.slice(split),
  ]);

  return {
    system: parts.map((part) => part.text).join(''),
    parts,
    tools: facts.tools,
    warnings: [
      ...(facts.thread === null ? ['The thread ID is determined when a turn starts.'] : []),
      ...(sharedIsValid ? [] : ['The saved shared prompt uses a field that is unavailable.']),
      ...(warning === null ? [] : [warning]),
    ],
    versions: [
      { prompt: 'profile', itemID: facts.profile.agentID, version: facts.profile.version },
      ...Object.entries<HeldPrompt | null>({ ...stored }).flatMap(([prompt, held]) =>
        held === null || held.version === 0
          ? []
          : [{ prompt, itemID: held.itemID, version: held.version }],
      ),
    ],
  };
}

type Part = RenderedThreadPrompt['parts'][number];

function collectSharedParts(
  request: ThreadPromptRequest,
  owner: ReadonlyMap<string, string>,
  override: PromptOverride | undefined,
): readonly Part[] {
  const layout = override?.template ?? sharedPrompt.template;

  const values = new Map(owner);
  const slots = new Map<string, Part>();

  for (const [name, part] of Object.entries(sharedPrompt.parts)) {
    const path = `parts.${name}`;
    const custom = override?.parts[name];
    const text = fillTemplate(custom ?? part.text, values);
    const source = pickSource(request, 'shared', name, custom !== undefined);

    slots.set(path, buildSharedPart(name, text, source));
    values.set(path, text);
  }

  const hasLayout = override?.template !== undefined && override.template !== null;
  const layoutSource = pickSource(request, 'shared', TEMPLATE_PART, hasLayout);
  const result: Part[] = [];
  let offset = 0;

  const used = new Set<string>();

  for (const slot of layout.matchAll(TEMPLATE_PATH_PATTERN)) {
    if (offset < slot.index) {
      result.push(buildSharedPart(TEMPLATE_PART, layout.slice(offset, slot.index), layoutSource));
    }

    const path = slot[1]?.trim() ?? '';
    const part = slots.get(path);

    if (part === undefined) {
      result.push(buildSharedPart(TEMPLATE_PART, owner.get(path) ?? '', layoutSource));
    } else {
      result.push(part);
      used.add(path);
    }

    offset = slot.index + slot[0].length;
  }

  if (offset < layout.length) {
    result.push(buildSharedPart(TEMPLATE_PART, layout.slice(offset), layoutSource));
  }

  if (!result.some((part) => part.id === 'shared._template')) {
    result.push({
      ...buildSharedPart(TEMPLATE_PART, '', layoutSource),
      leftOut: 'The layout adds no text of its own.',
    });
  }

  for (const [path, part] of slots) {
    if (!used.has(path)) {
      result.push({ ...part, text: '', leftOut: 'The layout leaves this part out.' });
    }
  }

  return result;
}

function pickSource(
  request: ThreadPromptRequest,
  prompt: string,
  part: string | null,
  isSaved: boolean,
): Part['source'] {
  if (
    request.draft?.prompt === prompt &&
    (request.draft.part === part || request.draft.part === null)
  ) {
    return 'draft';
  }

  return isSaved ? 'saved' : 'built-in';
}

function buildSharedPart(name: string, text: string, source: Part['source']): Part {
  return {
    id: `shared.${name}`,
    section: 'shared',
    text,
    source,
    affects: 'every-agent',
    editable: true,
    leftOut: text === '' ? 'This part is empty.' : null,
  };
}

function collectThreadParts(
  facts: ThreadPromptFacts,
  placements: Readonly<Record<string, FeaturePart>>,
  values: ReadonlyMap<string, string>,
): readonly Part[] {
  const name = facts.owner.name;
  const thread = facts.thread;

  const end = facts.canEndSilently
    ? ' You can end any turn without more text by calling turn_end_silently last.'
    : '';

  const send = facts.canSend ? 'To tell another thread something, send a message there.' : null;

  const reminders = facts.hasReminders
    ? 'A due reminder posts one note to its thread for everyone currently taking part. You can finish the reply you are writing before you take up the note.'
    : null;

  const audience = `${name} can read this thread and write here at any time. ${name} sees the text you write outside tool calls, including text before a call. Your replies stay in this thread.`;
  const interrupt = `A message from ${name} or another agent can interrupt a reply you’re writing. Check what you already posted before continuing. If an action needs approval, you can end your turn. The answer comes back to you here.${end}`;
  const location = thread === null ? null : `You are in thread ${thread.id}.`;

  // The same words whoever takes part, because a changed prompt opens another transcript.
  const participants =
    thread === null
      ? null
      : `Other agents can take part in this thread. You’re told who they are when your context starts, and again when one joins, leaves or is renamed. Everyone taking part receives the messages posted here and can reply at once. A message from another agent can interrupt you as ${name}’s can. The other agents see what you post, including words before tool calls, and do not see your tool results.`;

  return [
    buildGeneratedPart('thread.id', location, 'The thread is chosen when a turn starts.'),
    buildGeneratedPart('thread.audience', audience),
    buildGeneratedPart('thread.interruptions', interrupt),
    buildGeneratedPart('thread.send', send, 'This agent cannot send to another thread.'),
    buildGeneratedPart('thread.reminders', reminders, 'This agent has no reminder tools.'),
    ...(facts.idleWakeGuidance === undefined
      ? []
      : [buildGeneratedPart('thread.idle-clock', facts.idleWakeGuidance)]),
    buildGeneratedPart(
      'thread.participants',
      participants,
      'The thread is chosen when a turn starts.',
    ),
    ...Object.entries(placements).map(([id, part]) => buildFeaturePart(facts, id, part, values)),
  ];
}

function buildGeneratedPart(id: string, text: string | null, leftOut: string | null = null): Part {
  return {
    id,
    text: text ?? '',
    section: 'thread',
    source: 'generated',
    affects: 'this-thread',
    editable: false,
    leftOut: text === null ? leftOut : null,
  };
}

function buildFeaturePart(
  facts: ThreadPromptFacts,
  id: string,
  part: FeaturePart,
  values: ReadonlyMap<string, string>,
): Part {
  const isGranted =
    part.tools === undefined
      ? part.features.some((feature) => facts.features.includes(feature))
      : part.tools.some((name) => facts.tools.some((tool) => tool.name === name));

  const text = isGranted ? fillTemplate(part.text, values).trim() : null;

  return {
    ...buildGeneratedPart(`thread.${id}`, text, 'This agent lacks the tool for this guidance.'),
    source: 'distribution',
  };
}

function addSpacing(blocks: readonly (readonly Part[])[]): readonly Part[] {
  let hasText = false;

  return blocks.flatMap((block) => {
    const first = block.findIndex((part) => part.text !== '');
    const prefix = hasText ? '\n\n' : '';

    hasText ||= first !== -1;

    return block.map((part, index) =>
      index === first ? { ...part, text: prefix + part.text } : part,
    );
  });
}

function collectAgentParts(request: ThreadPromptRequest): readonly Part[] {
  const facts = request.facts;
  const stored = request.stored;

  const agent = {
    ...buildGeneratedPart('agent-identity', renderAgentIdentity(facts.profile.name, facts.memory)),
    section: 'agent' as const,
    affects: 'this-agent' as const,
  };

  return [
    agent,
    buildAgentPart(request, PERSONA_NAME, stored.persona, facts.profile.persona),
    buildAgentPart(request, INSTRUCTIONS_NAME, stored.instructions, facts.profile.instructions),
  ];
}

function buildAgentPart(
  request: ThreadPromptRequest,
  name: typeof PERSONA_NAME | typeof INSTRUCTIONS_NAME,
  held: HeldPrompt | null,
  initial: string | null,
): Part {
  const body = held?.body;
  const text = body?.kind === 'persona' ? body.text : (initial ?? '');
  const source = pickSource(request, name, null, body !== undefined);

  return {
    id: `agent-${name}`,
    section: 'agent',
    text,
    source: source === 'built-in' && initial !== null ? 'profile' : source,
    affects: 'this-agent',
    editable: true,
    leftOut: text === '' ? 'This agent has no text here.' : null,
  };
}
