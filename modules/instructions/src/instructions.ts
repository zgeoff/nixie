import { defineFeature } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { PERSONA_NAME } from './constants.ts';
import { buildEdit } from './operations/build-edit.ts';
import { buildList } from './operations/build-list.ts';
import { buildPreview } from './operations/build-preview.ts';
import { buildRead } from './operations/build-read.ts';
import { buildVersions } from './operations/build-versions.ts';
import type { InstructionsParts } from './operations/types.ts';
import { buildPromptRegistry } from './prompt/build-prompt-registry.ts';
import { collectPromptsWithoutSafety } from './prompt/collect-prompts-without-safety.ts';
import { renderPrompt } from './prompt/render-prompt.ts';
import { buildPromptField } from './schema/build-prompt-field.ts';
import { collectUnusedPrompts } from './state/collect-unused-prompts.ts';
import { collectUsedOverrides } from './state/collect-used-overrides.ts';
import { createCurrentBodies } from './state/create-current-bodies.ts';
import { createPromptVersions } from './state/create-prompt-versions.ts';
import type { InstructionsTables } from './state/create-prompt-versions.ts';
import { parsePromptBody } from './state/parse-prompt-body.ts';
import { readHeldPrompt } from './state/read-held-prompt.ts';
import type { InstructionsOptions, PromptContexts, PromptWithoutSafety } from './types.ts';

interface RenderedTask extends Omit<PromptContexts['task'], 'persona'> {
  readonly hasPersona: boolean;
}

// The user's persona and prompt overrides, each a versioned item that is edited a part at a time, and
// the prompts rendered from them. One per host.
export function instructions(options: InstructionsOptions) {
  const registry = buildPromptRegistry(options);
  const versions = createPromptVersions();

  const kit = defineFeature<InstructionsTables>()({
    name: 'instructions',
    subjects: { prompt: { shortIDPrefix: 'prm', forget: 'plain' } },
    migrations: [...versions.migrations],
  });

  const current = createCurrentBodies('instructions.prompt', parsePromptBody);

  const parts: InstructionsParts = {
    registry,
    versions,
    promptField: buildPromptField(options.prompts ?? {}),
    listHeld: () => current.list(),
    isOwner: options.isOwner,
    onSafetyMissing: options.onSafetyMissing ?? (() => {}),
    onUnused: options.onUnused ?? (() => {}),
  };

  const feature = kit.feature({
    about: 'read and change your persona and the prompts that say how you work.',
    operations: {
      'instructions.list': kit.operation(buildList(parts)),
      'instructions.read': kit.operation(buildRead(parts)),
      'instructions.edit': kit.operation(buildEdit(parts)),
      'instructions.preview': kit.operation(buildPreview(parts)),
      'instructions.versions': kit.operation(buildVersions(parts)),
    },
    projections: [versions.projection],
    inMemory: [current.projection],
  });

  const listBodies = () => current.list().map((held) => held.body);
  const collectUsed = () => collectUsedOverrides(registry, listBodies());

  const pickPersona = (): string =>
    listBodies().flatMap((body) => (body.kind === 'persona' ? [body.text] : []))[0] ?? '';

  return {
    feature,

    // The session prompt from the persona and overrides committed so far. Call it after the host
    // has started, when the replay has filled them in.
    renderSession: (context: Omit<PromptContexts['session'], 'persona'>) =>
      renderPrompt(
        registry.session,
        { ...context, persona: pickPersona() },
        collectUsed()['session'],
      ),

    // The built-in safety part of the session prompt alone, for work that must read nothing the user
    // wrote. Neither the persona nor an override reaches it.
    renderSafety: (context: Omit<PromptContexts['session'], 'persona'>) =>
      renderPrompt(
        { ...registry.session, template: '{{ parts.safety }}' },
        { ...context, persona: '' },
        undefined,
      ),

    // The prompt of one task. A task created without the persona reads none.
    renderTask: (context: RenderedTask) => {
      const { hasPersona, ...shown } = context;
      const persona = hasPersona ? pickPersona() : '';

      return renderPrompt(registry.task, { ...shown, persona }, collectUsed()['task']);
    },

    // A prompt that another package brought, from the values it names.
    render: (prompt: string, values: Readonly<Record<string, string>>) => {
      const entry = registry.added[prompt];

      invariant(entry !== undefined, `no package brought a prompt named ${prompt}`);

      return renderPrompt(entry, { persona: pickPersona(), values }, collectUsed()[prompt]);
    },

    // The persona alone, for a small request in the assistant's voice. Empty when there is none. It
    // reads in its caller's transaction, so a forget of the persona reaches what the caller makes.
    readPersona: kit.readPort(async (tx): Promise<string> => {
      const held = await readHeldPrompt(tx, parts, PERSONA_NAME);

      return held?.body.kind === 'persona' ? held.body.text : '';
    }),

    // The prompts in use whose safety part is replaced or left out.
    readPromptsWithoutSafety: (): readonly PromptWithoutSafety[] =>
      collectPromptsWithoutSafety(registry, collectUsed()),

    // The prompts whose override names something that is gone, so the built-in one serves.
    readUnusedPrompts: (): readonly string[] => collectUnusedPrompts(registry, listBodies()),
  };
}
