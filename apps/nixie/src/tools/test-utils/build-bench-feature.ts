import type {
  ModelMessage,
  ModelProvider,
  ModelTakes,
  ToolHolder,
  ToolSpec,
  ToolSurfaceFor,
} from '@heynixie/agent';
import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { Scope, UseLimit, WiredRead } from '@heynixie/kernel';
import { messages, runner, text } from '@heynixie/threads';
import type { Message, Step } from '@heynixie/threads';
import { z } from 'zod';

interface BenchTables {
  bench_jobs: { thread_id: string; model: string | null };
}

interface BenchScope extends Scope {
  readonly name: 'bench';
  readonly tables: BenchTables;
  readonly subjects: 'bench.job';
}

export interface BenchModel {
  readonly provider: ModelProvider;
  readonly takes: ModelTakes;
}

export interface BenchOptions {
  readonly surface: ToolSurfaceFor<ToolHolder>;

  // The models a job may name. null is the choice of a job that names none.
  readonly findModel: (choice: string | null) => BenchModel | null;

  // What a job's start may choose, each from the feature that owns it.
  readonly limits: Readonly<Record<string, (chosen: readonly string[]) => UseLimit>>;

  // Words a message that isn't plain text, such as a late result. Left out, the model reads its type.
  readonly wordMessage?: (message: Message, threadID: string) => Promise<string>;

  // Each request's tools, for the test to read.
  readonly onRequest: (threadID: string, tools: readonly ToolSpec[]) => void;
}

const names = z.array(z.string());
const limitNames = z.record(z.string(), names);

const startInput = z.object({
  id: z.string(),
  brief: z.string(),
  operations: z.array(z.string()).optional(),
  model: z.string().optional(),
  only: limitNames.optional(),
});

const refusalNames = names.readonly();

const refusalSchema = z.object({
  kind: z.enum(['wider', 'unknown-model']),
  names: refusalNames,
});

// A stand-in for tasks run by a model: a job starts jobs, each with a model and limits of its own,
// and the transcript is kept in memory.
export function buildBenchFeature(options: BenchOptions) {
  const kit = defineFeature<BenchTables>()({
    name: 'bench',
    subjects: { job: { shortIDPrefix: 'j' } },
    migrations: [
      {
        name: 'create-jobs',
        up: (db) =>
          db.schema
            .createTable('bench_jobs')
            .addColumn('thread_id', 'text', (column) => column.primaryKey())
            .addColumn('model', 'text')
            .execute(),
      },
    ],
    uses: {
      threads: messages({}),
      work: runner<BenchScope>({
        slots: 2,
        step: (step) => runBenchStep(step),
      }),
    },
  });

  const threads = kit.uses.threads;
  const work = kit.uses.work;

  const transcripts = new Map<string, ModelMessage[]>();

  const readChoice = async (step: Step<BenchScope>): Promise<string | null> => {
    const row = await step.commit((tx) =>
      tx.db
        .selectFrom('bench_jobs')
        .select('model')
        .where('thread_id', '=', step.thread.id)
        .executeTakeFirst(),
    );

    return row?.model ?? null;
  };

  const runBenchStep = async (step: Step<BenchScope>): Promise<void> => {
    const threadID = step.thread.id;
    const transcript = transcripts.get(threadID) ?? [];

    transcripts.set(threadID, transcript);

    const unread = await step.unread();

    for (const message of unread) {
      const worded = text.is(message)
        ? (message.value?.text ?? '')
        : await options.wordMessage?.(message, threadID);

      transcript.push({ role: 'user', text: worded ?? message.type });
    }

    await step.commit((tx) => tx.take(unread));

    const choice = await readChoice(step);

    const model = options.findModel(choice);

    if (model !== null) {
      await runBenchTurn(step, model, transcript);
    }
  };

  const runBenchTurn = async (
    step: Step<BenchScope>,
    model: BenchModel,
    transcript: ModelMessage[],
  ): Promise<void> => {
    const threadID = step.thread.id;

    while (true) {
      const listing = {
        canLoad: model.takes.canLoadTools,
        loaded: transcript.flatMap((message) =>
          message.role === 'result' ? (message.loads ?? []) : [],
        ),
      };

      const tools = await options.surface({ capability: holdTools(step, '') }).specs(listing);

      options.onRequest(threadID, tools);

      const request = { cacheKey: threadID, system: '', tools, messages: transcript };

      const answer = await readAnswer(model.provider, request, step.stopped);

      if (answer === null) {
        return;
      }

      transcript.push(answer);

      const calls = answer.content.filter((block) => block.type === 'call');

      for (const call of calls) {
        const outcome = await options.surface({ capability: holdTools(step, call.id) }).use({
          threadID,
          toolUseID: call.id,
          name: call.name,
          input: call.input,
          seen: [],
          seenMarks: [],
          listing,
          signal: step.stopped,
        });

        transcript.push({
          role: 'result',
          callID: call.id,
          name: call.name,
          isError: outcome.isError,
          text: outcome.text,
          ...(outcome.loads === undefined ? {} : { loads: outcome.loads }),
        });
      }

      // Keeps that the step read these, so a late answer comes as a message.
      await step.commit(() => Promise.resolve());

      if (calls.length === 0) {
        return;
      }
    }
  };

  const start = kit.operation({
    description: 'Starts a job.',
    input: startInput,
    output: z.null(),
    refusal: refusalSchema,
    describeRefusal: () => 'A job can not have what its starter lacks.',
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Start ${input.id}`, fields: [] }),
    check: (input) =>
      input.model !== undefined && options.findModel(input.model) === null
        ? refuse({ kind: 'unknown-model', names: [input.model] })
        : undefined,
    apply: async (tx, input) => {
      const starter = tx.action.cause.find((subject) => subject.type === 'threads.thread')?.id;
      const reach = starter === undefined ? null : await work.readReach(tx.wired, starter);

      const wider = (input.operations ?? []).filter(
        (name) => reach?.operations.includes(name) === false,
      );

      if (wider.length > 0) {
        return refuse({ kind: 'wider', names: wider });
      }

      const job = tx.newSubject('bench.job');

      await tx.append({
        kind: 'bench.started',
        subject: job,
        clear: { threadID: input.id, model: input.model ?? null },
      });

      await work.open(tx.wired, {
        id: input.id,
        name: input.id,
        cause: [job],
        ...(starter === undefined ? {} : { startedBy: starter }),
      });

      const onlyUses = Object.entries(input.only ?? {}).flatMap(([name, chosen]) => {
        const limit = options.limits[name];

        return limit === undefined ? [] : [limit(chosen)];
      });

      await work.begin(tx.wired, input.id, {
        run: job,
        onlyUses,
        ...(input.operations === undefined ? {} : { operations: input.operations }),
      });

      await threads.deliver(tx.wired, input.id, 'text', {
        key: 'brief',
        value: { text: input.brief, files: [] },
        copies: [],
        wake: true,
        from: { action: tx.action },
      });

      return done(null);
    },
  });

  const feature = kit.feature({
    operations: { 'bench.start': start },
    projections: [
      kit.projection({
        name: 'jobs',
        version: '1',
        kinds: ['bench.started'],
        reset: async (db) => {
          await db.deleteFrom('bench_jobs').execute();
        },
        apply: async (db, event) => {
          const model = event.clear['model'];

          await db
            .insertInto('bench_jobs')
            .values({
              thread_id: String(event.clear['threadID']),
              model: typeof model === 'string' ? model : null,
            })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    readReach: (wired: WiredRead, threadID: string) => work.readReach(wired, threadID),

    // Everything the thread's model has read, in order.
    readHeard: (threadID: string): readonly string[] =>
      (transcripts.get(threadID) ?? []).flatMap((message) =>
        message.role === 'result' || message.role === 'user' ? [message.text ?? ''] : [],
      ),
    readResults: (threadID: string): readonly string[] =>
      (transcripts.get(threadID) ?? []).flatMap((message) =>
        message.role === 'result' ? [message.text] : [],
      ),
  };
}

// The surface acts through the step, so a step that runs again after a crash repeats nothing.
function holdTools(step: Step<BenchScope>, callID: string): ToolHolder['capability'] {
  return {
    list: step.capability.list,
    onlyUses: step.capability.onlyUses,
    actUnchecked: (operation, input) => step.act(callID, operation, input),
  };
}

async function readAnswer(
  provider: ModelProvider,
  request: Parameters<ModelProvider['stream']>[0],
  signal: AbortSignal,
) {
  for await (const event of provider.stream(request, signal)) {
    if (event.kind === 'answer') {
      return event.message;
    }
  }

  return null;
}
