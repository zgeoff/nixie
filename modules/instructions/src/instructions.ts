import { defineFeature } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { INSTRUCTIONS_NAME, PERSONA_NAME, PROMPT_SUBJECT_TYPE } from './constants.ts';
import { buildEdit } from './operations/build-edit.ts';
import { buildList } from './operations/build-list.ts';
import { buildPreview } from './operations/build-preview.ts';
import { buildRead } from './operations/build-read.ts';
import { buildRenderResults } from './operations/build-render-results.ts';
import { buildRender } from './operations/build-render.ts';
import { buildVersions } from './operations/build-versions.ts';
import { RENDER_TOOL } from './operations/constants.ts';
import type { InstructionsParts } from './operations/types.ts';
import { buildPromptRegistry } from './prompt/build-prompt-registry.ts';
import { collectPromptsWithoutSafety } from './prompt/collect-prompts-without-safety.ts';
import { renderPrompt } from './prompt/render-prompt.ts';
import { renderThreadPrompt } from './prompt/render-thread-prompt.ts';
import { buildPromptField } from './schema/build-prompt-field.ts';
import { agentIDSchema } from './schema/constants.ts';
import { markPromptID } from './schema/mark-prompt-id.ts';
import { buildPromptTarget } from './state/build-prompt-target.ts';
import { collectUnusedPrompts } from './state/collect-unused-prompts.ts';
import { collectUsedOverrides } from './state/collect-used-overrides.ts';
import { createCurrentBodies } from './state/create-current-bodies.ts';
import { createPromptVersions } from './state/create-prompt-versions.ts';
import type { InstructionsTables } from './state/create-prompt-versions.ts';
import { parsePromptBody } from './state/parse-prompt-body.ts';
import { readHeldPrompt } from './state/read-held-prompt.ts';
import { readThreadPromptTexts } from './state/read-thread-prompt-texts.ts';
import type {
  InstructionsOptions,
  PromptProfile,
  PromptWithoutSafety,
  ThreadPromptFacts,
} from './types.ts';

// The user's persona and prompt overrides, each a versioned item that is edited a part at a time, and
// the prompts rendered from them. One per host.
export function instructions(options: InstructionsOptions) {
  const definitions = buildPromptRegistry(options);

  const registry =
    options.threads === undefined
      ? definitions
      : { shared: definitions.shared, added: definitions.added };

  const versions = createPromptVersions();

  const kit = defineFeature<InstructionsTables>()({
    name: 'instructions',
    subjects: { prompt: { shortIDPrefix: 'prm', forget: 'plain' } },
    migrations: [...versions.migrations],
  });

  const current = createCurrentBodies('instructions.prompt', parsePromptBody);

  const parts: InstructionsParts = {
    threads: options.threads,
    placements: options.threadPlacements ?? options.placements ?? {},
    registry,
    versions,
    promptField: buildPromptField(options.prompts ?? {}, options.threads !== undefined),
    agentIDField: markPromptID(agentIDSchema, options.threads?.subjects.agent),
    listHeld: () => current.list(),
    isOwner: options.isOwner,
    onSafetyMissing: options.onSafetyMissing ?? (() => {}),
    onUnused: options.onUnused ?? (() => {}),
  };

  const definition = {
    about: 'read and change your persona and the prompts that say how you work.',
    operations: {
      'instructions.list': kit.operation(buildList(parts)),
      'instructions.read': kit.operation(buildRead(parts)),
      'instructions.edit': kit.operation(buildEdit(parts)),
      'instructions.preview': kit.operation(buildPreview(parts)),
      'instructions.versions': kit.operation(buildVersions(parts)),
      'instructions.render': kit.operation(buildRender(parts)),
    },
    projections: [versions.projection],
    inMemory: [current.projection],
  };

  const feature = kit.feature(definition);

  const renderResults = buildRenderResults(
    parts,
    kit.readPort((tx) => Promise.resolve(tx)),
  );

  const listBodies = () => current.list().map((held) => held.body);
  const collectUsed = () => collectUsedOverrides(registry, listBodies());

  const pickPersona = (): string =>
    listBodies().flatMap((body) =>
      body.kind === 'persona' && body.agentID === undefined && body.field === undefined
        ? [body.text]
        : [],
    )[0] ?? '';

  return {
    feature,
    withRender: kit.feature({
      ...definition,
      operations: {
        ...definition.operations,
        [RENDER_TOOL.operation]: kit.operation(renderResults.operation),
      },
    }),
    renderResults: renderResults.binding,

    renderThread: kit.readPort(async (tx, facts: ThreadPromptFacts) =>
      renderThreadPrompt({
        facts,
        registry,
        placements: parts.placements,
        stored: await readThreadPromptTexts(tx, parts, facts.profile),
      }),
    ),

    writePersonaAssignment: kit.port(async (tx, agentID: string) => {
      const held = await readHeldPrompt(tx, parts, PERSONA_NAME);

      if (held?.body.kind !== 'persona') {
        return;
      }

      const target = await readHeldPrompt(tx, parts, PERSONA_NAME, agentID);

      invariant(target === null, 'the installed persona has a single destination');

      const assigned = await versions.edit(
        tx,
        { type: PROMPT_SUBJECT_TYPE, id: held.itemID },
        {
          base: held.version,
          body: { ...held.body, agentID },
        },
      );

      invariant(
        assigned.kind === 'applied',
        'the installed persona keeps its history with the agent',
      );
    }),
    readAgentTexts: kit.readPort(async (tx, profile: PromptProfile) => {
      const persona = buildPromptTarget(PERSONA_NAME, profile);
      const guidance = buildPromptTarget(INSTRUCTIONS_NAME, profile);

      const [personaText, instructionsText] = await Promise.all([
        readHeldPrompt(tx, parts, persona.prompt, persona.agentID),
        readHeldPrompt(tx, parts, guidance.prompt, guidance.agentID),
      ]);

      return {
        persona: personaText?.body.kind === 'persona' ? personaText.body.text : profile.persona,
        instructions:
          instructionsText?.body.kind === 'persona'
            ? instructionsText.body.text
            : profile.instructions,
      };
    }),

    // A prompt that another package brought, from the values it names.
    render: (
      prompt: string,
      values: Readonly<Record<string, string>>,
      persona: string = pickPersona(),
    ) => {
      const entry = registry.added[prompt];

      invariant(entry !== undefined, `no package brought a prompt named ${prompt}`);

      return renderPrompt(entry, { persona, values }, collectUsed()[prompt]);
    },

    // The persona alone, for a small request in the assistant's voice. Empty when there is none. It
    // reads in its caller's transaction. Activity lists the persona as read only when that caller is an
    // action, and a read from a worker or a turn leaves no record there.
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
