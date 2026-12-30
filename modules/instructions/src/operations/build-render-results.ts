import { done, refuse } from '@heynixie/kernel';
import type {
  ActionOrigin,
  JsonObject,
  Operation,
  ReadTx,
  SubjectRef,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import { z } from 'zod';
import type { RenderInput, RenderRefusal } from '../schema/render/constants.ts';
import { renderOutputSchema, renderRefusalSchema } from '../schema/render/constants.ts';
import { buildRenderInput } from './build-render-input.ts';
import { READ_IMPACT, RENDER_DESCRIPTION, RENDER_TOOL } from './constants.ts';
import { readRenderedPrompt } from './read-rendered-prompt.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

const draftIDSchema = z.uuid();
const CONTENT_ARGS = ['draft'] as const;

const stampSchema = z.strictObject({
  stamp: z.string(),
  versions: renderOutputSchema.shape.versions,
});

const referenceSchema = z.strictObject({
  actorID: z.string(),
  agentID: z.string(),
  threadID: z.string().exactOptional(),
  snapshot: z.union([stampSchema, z.strictObject({ draftID: draftIDSchema })]),
});

type RenderReference = z.infer<typeof referenceSchema>;

type Draft = NonNullable<RenderInput['draft']>;

type Selection = Omit<RenderInput, 'draft'>;

type ReferenceInput = Selection & { readonly draft?: string | undefined };

interface StagedDraft {
  readonly threadID: string;
  readonly actorID: string;
  readonly draft: Draft;
  stamp: string | null;
}

interface DraftSource {
  readonly id: string;
  readonly actorID: string;
  readonly threadID: string;
}

interface RenderTransactions {
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
}

type RenderTx = ReadTx<InstructionsScope>;

export function buildRenderResults(
  parts: InstructionsParts,
  readHere: WiredReadPort<[], RenderTx>,
) {
  const modelInput = buildRenderInput(parts);
  const input = modelInput.extend({ draft: draftIDSchema.exactOptional() });

  const drafts = new Map<string, StagedDraft>();

  const draftMissing = 'This draft is unavailable. Submit it again to preview it.';

  const operation: Operation<InstructionsScope, ReferenceInput, RenderReference, RenderRefusal> = {
    description: RENDER_DESCRIPTION,
    toolName: RENDER_TOOL.name,
    input,
    output: referenceSchema,
    refusal: renderRefusalSchema,
    describeRefusal: (refusal) => refusal.message,
    content: CONTENT_ARGS,
    impact: (given) => buildRenderImpact(parts, given),
    describe: (given) => ({
      sentence: 'Preview the prompt for an agent',
      fields: [
        { label: 'Agent', value: given.agentID },
        ...(given.threadID === undefined ? [] : [{ label: 'Thread', value: given.threadID }]),
      ],
    }),
    apply: async (tx, given) => {
      const { draft: draftID, ...selection } = given;
      const draft = draftID === undefined ? undefined : drafts.get(draftID);
      const actorID = tx.action.actor.id;

      if (draftID !== undefined && (draft?.actorID !== actorID || draft.stamp !== null)) {
        return refuse({ kind: 'draft', message: draftMissing });
      }

      const result = await readRenderedPrompt(tx, parts, {
        input: { ...selection, ...(draft === undefined ? {} : { draft: draft.draft }) },
        asker: tx.action,
      });

      if (result.kind !== 'done') {
        return result;
      }

      // Pin the displayed facts as well as the versions. Only the process keeps a draft's stamp.
      const stamp = tx.fingerprint(JSON.stringify(result.value));

      if (draft !== undefined) {
        tx.afterCommit(() => {
          draft.stamp = stamp;
        });
      }

      return done({
        ...selection,
        actorID,
        snapshot: draftID === undefined ? { stamp, versions: result.value.versions } : { draftID },
      });
    },
  };

  const binding = {
    operations: new Map([[RENDER_TOOL.name, RENDER_TOOL.operation]]),
    inputs: new Map([
      [
        RENDER_TOOL.operation,
        {
          schema: z.toJSONSchema(modelInput, { io: 'input' }),
          keep: (given: JsonObject, source: DraftSource): JsonObject | null => {
            const parsed = modelInput.safeParse(given);

            if (!parsed.success) {
              return null;
            }

            const { draft, ...selection } = parsed.data;

            if (draft !== undefined) {
              drafts.set(source.id, {
                threadID: source.threadID,
                actorID: source.actorID,
                draft,
                stamp: null,
              });
            }

            return {
              ...selection,
              ...(draft === undefined ? {} : { draft: source.id }),
            };
          },
          clear: (threadID: string) => {
            for (const [id, draft] of drafts) {
              if (draft.threadID === threadID) {
                drafts.delete(id);
              }
            }
          },
        },
      ],
    ]),
    read: (
      name: string,
      reference: unknown,
      asker: ActionOrigin,
      transactions: RenderTransactions,
    ) => {
      const found = referenceSchema.safeParse(reference);

      const unavailable = {
        text: 'This preview is unavailable. Render the prompt again.',
        isError: true,
        body: null,
      };

      const policy = parts.threads?.renderPolicy;

      if (
        name !== RENDER_TOOL.operation ||
        policy === undefined ||
        !found.success ||
        found.data.actorID !== asker.actor.id
      ) {
        return Promise.resolve(unavailable);
      }

      const { snapshot, actorID: _actorID, ...selection } = found.data;
      const impact = buildRenderImpact(parts, selection);

      if (!asker.mayUse(name, impact.uses)) {
        return Promise.resolve(unavailable);
      }

      const draft = 'draftID' in snapshot ? drafts.get(snapshot.draftID) : undefined;

      if ('draftID' in snapshot && draft?.actorID !== asker.actor.id) {
        return Promise.resolve({ ...unavailable, text: draftMissing });
      }

      const expected = 'stamp' in snapshot ? snapshot.stamp : draft?.stamp;

      return transactions.read(async (wired) => {
        const tx = await readHere(wired);

        const ruling = await policy(wired, {
          actor: asker.actor,
          cause: asker.cause,
          check: { kind: 'new' },
          operation: name,
          input: { ...selection, ...('draftID' in snapshot ? { draft: snapshot.draftID } : {}) },
          inputDigest: '',
          contentArgs: CONTENT_ARGS,
          effects: [name],
          impact: { ...impact, contacts: [] },
          presence: null,
          atMs: tx.nowMs,
        });

        if (ruling.kind === 'deny') {
          return unavailable;
        }

        const result = await readRenderedPrompt(tx, parts, {
          input: {
            ...selection,
            ...(draft === undefined ? {} : { draft: draft.draft }),
          },
          asker,
          ...('versions' in snapshot ? { versions: snapshot.versions } : {}),
        });

        if (result.kind !== 'done') {
          return unavailable;
        }

        const body = JSON.stringify(result.value);

        return tx.fingerprint(body) === expected
          ? {
              text: 'Rendered prompt',
              body,
              isError: false,
              ...(draft === undefined ? {} : { skipCopy: true as const }),
            }
          : unavailable;
      });
    },
  };

  return { binding, operation };
}

function buildRenderImpact(parts: InstructionsParts, selection: Selection) {
  const subjects = parts.threads?.subjects;

  const uses: readonly SubjectRef[] = [
    ...(subjects?.agent === undefined ? [] : [{ type: subjects.agent, id: selection.agentID }]),
    ...(subjects === undefined || selection.threadID === undefined
      ? []
      : [{ type: subjects.thread, id: selection.threadID }]),
  ];

  return { ...READ_IMPACT, uses };
}
