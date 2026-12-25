import type { Description, InvalidInput, ReadTx, SubjectRef } from '@heynixie/kernel';
import { defineFeature, done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { normalizeInstructions } from './definitions/normalize-instructions.ts';
import { buildPromptRegistry } from './prompt/build-prompt-registry.ts';
import { collectOverrideIssues } from './prompt/collect-override-issues.ts';
import { renderPrompt } from './prompt/render-prompt.ts';
import { changeInputSchema, changeRefusalSchema, readOutputSchema } from './schema/constants.ts';
import type { ChangeInput, ReadOutput } from './schema/constants.ts';
import type { PromptBody } from './schema/prompt-body-schema.ts';
import { createCurrentBodies } from './state/create-current-bodies.ts';
import { createPromptVersions } from './state/create-prompt-versions.ts';
import type { InstructionsTables } from './state/create-prompt-versions.ts';
import { parsePromptBody } from './state/parse-prompt-body.ts';
import type {
  InstructionsOptions,
  PromptContexts,
  PromptOverrides,
  PromptRegistry,
} from './types.ts';

interface InstructionsScope {
  readonly name: 'instructions';
  readonly tables: InstructionsTables;
  readonly subjects: 'instructions.prompt';
}

interface StoredPrompt {
  readonly item: SubjectRef;
  readonly version: number;
  readonly body: PromptBody;
}

const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

interface RenderedTask extends Omit<PromptContexts['task'], 'persona'> {
  readonly hasPersona: boolean;
}

// The owner's persona and prompt overrides, each a versioned item that only the owner changes, and
// the prompts rendered from them. One per host.
export function instructions(options: InstructionsOptions = {}) {
  const registry = buildPromptRegistry(options);
  const prompts = createPromptVersions();

  const kit = defineFeature<InstructionsTables>()({
    name: 'instructions',
    subjects: { prompt: { shortIDPrefix: 'prm', forget: 'plain' } },
    migrations: [...prompts.migrations],
  });

  const current = createCurrentBodies('instructions.prompt', parsePromptBody);

  const readStored = async (
    tx: ReadTx<InstructionsScope>,
    state: 'any' | 'active',
  ): Promise<readonly StoredPrompt[]> => {
    const heads = await prompts.list(tx, { state });

    const reads = await prompts.readMany(
      tx,
      heads.map((head) => head.item),
    );

    return reads.flatMap((read) =>
      read.kind === 'found'
        ? [{ item: read.item.item, version: read.item.version, body: read.item.body }]
        : [],
    );
  };

  const operations = {
    'instructions.read': kit.operation({
      description:
        'Returns the persona and the override of each prompt, each with the version a change names.',
      input: z.strictObject({}),
      output: readOutputSchema,
      impact: () => READ_IMPACT,
      describe: () => ({ sentence: 'Read the persona and prompt overrides', fields: [] }),
      apply: async (tx) => {
        // This names each prompt as a source, so a forget reaches the answer too.
        const stored = await readStored(tx, 'any');

        const held = new Map(current.list().map((entry) => [entry.itemID, entry]));

        // The bodies that the prompts are rendered from, so one that nixie can't read shows here.
        return done(
          toReadOutput(
            registry,
            stored.flatMap((entry) => held.get(entry.item.id) ?? []),
          ),
        );
      },
    }),

    'instructions.change': kit.operation({
      description:
        'Sets the persona, or the override of one prompt, against the version you read. Leave base null when there is none yet.',
      input: changeInputSchema,
      output: z.strictObject({ version: z.int() }),
      refusal: changeRefusalSchema,
      check: (input) => collectChangeIssues(registry, input),
      impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
      describe: (input) => describeChange(input),
      apply: async (tx, input) => {
        const body = toPromptBody(input);
        const key = pickPromptKey(body);

        const stored = await readStored(tx, 'any');

        const existing = stored.find((entry) => pickPromptKey(entry.body) === key);

        if (existing === undefined) {
          if (input.base !== null) {
            return refuse({ code: 'stale', current: null });
          }

          const written = await prompts.write(tx, body);

          return written.kind === 'applied'
            ? done({ version: written.item.version })
            : refuse({ code: 'damaged', detail: JSON.stringify(written) });
        }

        if (input.base === null) {
          return refuse({ code: 'stale', current: existing.version });
        }

        const edited = await prompts.edit(tx, existing.item, { base: input.base, body });

        return match(edited)
          .with({ kind: 'applied' }, (applied) => done({ version: applied.item.version }))
          .with({ kind: 'unchanged' }, () => refuse({ code: 'unchanged' }))
          .with({ kind: 'stale' }, (stale) => refuse({ code: 'stale', current: stale.current }))
          .with({ kind: 'damaged' }, (damaged) =>
            refuse({ code: 'damaged', detail: damaged.detail }),
          )
          .with({ kind: 'missing' }, () => refuse({ code: 'stale', current: null }))
          .with({ kind: 'refused' }, (refused) =>
            refuse({ code: 'damaged', detail: refused.message }),
          )
          .exhaustive();
      },
    }),
  } as const;

  const feature = kit.feature({
    operations,
    projections: [prompts.projection],
    inMemory: [current.projection],
  });

  // Leaves out an override that a release no longer accepts, so the built-in prompt takes its place.
  const collectHeld = (): { persona: string; overrides: PromptOverrides } => {
    const active = current.list().filter((entry) => entry.state === 'active');
    let persona = '';

    const overrides: Record<string, { parts: Record<string, string>; template: string | null }> =
      {};

    for (const entry of active) {
      if (entry.body.kind === 'persona') {
        persona = entry.body.text;
      } else if (
        (Object.keys(entry.body.parts).length > 0 || entry.body.template !== null) &&
        collectOverrideIssues(registry, entry.body.prompt, entry.body).length === 0
      ) {
        overrides[entry.body.prompt] = { parts: entry.body.parts, template: entry.body.template };
      }
    }

    return { persona, overrides };
  };

  return {
    feature,

    // The session prompt from the persona and overrides committed so far. Call it after the host
    // has started, when the replay has filled them in.
    renderSession: (context: Omit<PromptContexts['session'], 'persona'>) => {
      const held = collectHeld();

      return renderPrompt(
        registry,
        'session',
        { ...context, persona: held.persona },
        held.overrides,
      );
    },

    // The prompt of one task. A task created without the persona reads none.
    renderTask: (context: RenderedTask) => {
      const { hasPersona, ...shown } = context;
      const held = collectHeld();
      const persona = hasPersona ? held.persona : '';

      return renderPrompt(registry, 'task', { ...shown, persona }, held.overrides);
    },
    readOverrides: (): PromptOverrides => collectHeld().overrides,

    // The persona alone, for a small request in the assistant's voice. Empty when there is none.
    readPersona: kit.readPort(async (tx): Promise<string> => {
      const stored = await readStored(tx, 'active');

      const bodies = stored.map((entry) => entry.body);

      return bodies.find((body) => body.kind === 'persona')?.text ?? '';
    }),
  };
}

function toReadOutput(
  registry: PromptRegistry,
  stored: readonly Pick<StoredPrompt, 'version' | 'body'>[],
): ReadOutput {
  const pickOverride = (prompt: 'session' | 'task') => {
    const found = stored.find(
      (entry) => entry.body.kind === 'override' && entry.body.prompt === prompt,
    );

    return found === undefined || found.body.kind !== 'override'
      ? null
      : {
          parts: found.body.parts,
          template: found.body.template,
          version: found.version,
          issues: collectOverrideIssues(registry, prompt, found.body).map((issue) => ({
            path: issue.path.map(String),
            message: issue.message,
          })),
        };
  };

  const persona = stored.find((entry) => entry.body.kind === 'persona');

  return {
    persona:
      persona === undefined || persona.body.kind !== 'persona'
        ? null
        : { text: persona.body.text, version: persona.version },
    session: pickOverride('session'),
    task: pickOverride('task'),
  };
}

function collectChangeIssues(
  registry: PromptRegistry,
  input: ChangeInput,
): readonly InvalidInput[] {
  return input.kind === 'override'
    ? collectOverrideIssues(registry, input.prompt, {
        parts: input.parts,
        template: input.template,
      })
    : [];
}

function describeChange(input: ChangeInput): Description {
  return match(input)
    .with({ kind: 'persona' }, (persona) => ({
      sentence: persona.text.trim() === '' ? 'Remove the persona' : 'Set the persona',
      fields: [
        { label: 'Persona', value: persona.text, edit: { path: ['text'], kind: 'text' as const } },
      ],
    }))
    .with({ kind: 'override' }, (override) => ({
      sentence: `Change the override of the ${override.prompt} prompt`,
      fields: [
        ...Object.entries(override.parts).map(([part, text]) => ({
          label: part,
          value: text,
          edit: { path: ['parts', part], kind: 'text' as const },
        })),
        ...(override.template === null
          ? []
          : [
              {
                label: 'Template',
                value: override.template,
                edit: { path: ['template'], kind: 'text' as const },
              },
            ]),
      ],
    }))
    .exhaustive();
}

function toPromptBody(input: ChangeInput): PromptBody {
  return match(input)
    .with({ kind: 'persona' }, (persona): PromptBody => ({
      kind: 'persona',
      text: normalizeInstructions(persona.text).trim(),
    }))
    .with({ kind: 'override' }, (override): PromptBody => ({
      kind: 'override',
      prompt: override.prompt,
      parts: Object.fromEntries(
        Object.entries(override.parts).map(([part, text]) => [part, trimLineBreaks(text)]),
      ),
      template: override.template === null ? null : trimLineBreaks(override.template),
    }))
    .exhaustive();
}

// An editor ends a file, and a YAML block scalar ends its text, with a line break that the
// prompt's own layout never wants.
function trimLineBreaks(text: string): string {
  return text.replace(/(?:\r\n|\r|\n)+$/u, '');
}

function pickPromptKey(body: PromptBody): string {
  return body.kind === 'persona' ? 'persona' : body.prompt;
}
