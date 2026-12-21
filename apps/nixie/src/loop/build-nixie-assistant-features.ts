import type { ModelProvider, WriteUpdate } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID, conversation } from '@heynixie/conversation';
import type { ThreadFile } from '@heynixie/conversation';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { FilesService } from '@heynixie/files';
import { instructions } from '@heynixie/instructions';
import type {
  Clock,
  IDSource,
  ServiceContext,
  UntypedCapability,
  WiredRead,
} from '@heynixie/kernel';
import { MEMORY_SEARCH_OWNER, memory } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';
import { reminders } from '@heynixie/reminders';
import type { Search } from '@heynixie/search';
import { skills } from '@heynixie/skills';
import type { CarriedJob } from '@heynixie/tasks';
import { time } from '@heynixie/time';
import invariant from 'tiny-invariant';
import { buildCodeFeature } from '../code/build-code-feature.ts';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieNotebook } from '../notebook/build-nixie-notebook.ts';
import type { Actors } from '../start/types.ts';
import type { NixieTaskPrices } from '../tasks/build-nixie-tasks.ts';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { NOTICE_SENDER } from './constants.ts';

// Where each request's model comes from: the role's effective profile in the models feature, and
// a provider built for that profile.
interface NixieModelSource {
  readonly readRole: (wired: WiredRead, role: ModelRole) => Promise<RoleProfile<ProviderProfile>>;
  readonly makeProvider: (profile: ProviderProfile) => ModelProvider;
}

export interface NixieAssistantOptions {
  // The owner's IANA zone, read on each use.
  readonly zone: () => string;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;

  // null runs no turn, for install, import and a host with no model; the transcript stays readable.
  readonly model: NixieModelSource | null;

  // The models feature's prices, which meter each task's dollar limit.
  readonly prices: NixieTaskPrices;

  // The ID source the host draws from.
  readonly ids: IDSource;

  // What a one-time import carries over into each job it schedules. A running start leaves it out.
  readonly readCarriedJob?: () => CarriedJob | null;

  // How long the conversation idles before the clock wakes it, as v1's conversation.wake_after. null
  // keeps the clock off.
  readonly wakeAfterMs: number | null;

  // Where the model's code runs. null refuses every code run, and says nixie has no code image.
  readonly codeRunner: NixieCodeRunner | null;

  // The clock the code feature stamps its records with.
  readonly clock: Clock;

  // The host's one search, whose memory share indexes and finds memory items.
  readonly search: Search;

  // Gets each step of every thread's running turn as the loop takes it, such as the conversation's
  // previews for the served live stream. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

// What the agent service's context and the conversation's capability are, once the host starts.
interface HeldAssistant {
  context: ServiceContext | null;
  capability: UntypedCapability | null;
}

// The assistant's features that the capabilities table types against: the conversation, skills,
// the notebook, memory, the instructions, time, reminders and code. The tasks feature and the agent
// service read the table, so they come after it.
export function buildNixieAssistantFeatures(
  actors: Actors,
  options: Pick<NixieAssistantOptions, 'zone' | 'search' | 'codeRunner' | 'clock'> & {
    readonly files: FilesService;
  },
) {
  const held: HeldAssistant = { context: null, capability: null };

  const readContext = (): ServiceContext => {
    invariant(held.context !== null, 'the assistant was used before its service started');

    return held.context;
  };

  const threadFiles = options.files.readThreadFile;

  const inbox = conversation({
    threadOnlySenders: [NOTICE_SENDER],
    giveFiles: options.files.give,
  });

  const instructing = instructions();

  const reminding = reminders({
    deliver: inbox.deliverFrom('reminders'),
    readZone: options.zone,
    seesAll: (actor) => actor.id === actors.owner.id,
  });

  const skilling = skills({
    assistantActorID: actors.assistant.id,
    renderOutsideText,
    conversationThreadID: CONVERSATION_THREAD_ID,
  });

  const surfaceOptions: ToolSurfaceOptions = {
    gate: skilling.gate,
    shortIDs: {
      readShortID: (subject, wired) => readContext().shortIDs.readShortID(subject, wired),
      resolve: (shortID, wired) => readContext().shortIDs.resolve(shortID, wired),
    },
    zone: options.zone,
    collectResultMarks: skilling.collectResultMarks,
    readFile: (threadID, fileID, wired) => threadFiles.readInfo(threadID, fileID, wired),
  };

  // What the model reads of a file a message in the conversation holds.
  const readMessageFile = async (wired: WiredRead, fileID: string): Promise<ThreadFile | null> => {
    const info = await threadFiles.readInfo(CONVERSATION_THREAD_ID, fileID, wired);

    const shortID =
      info === null
        ? null
        : await readContext().shortIDs.readShortID({ type: FILE_SUBJECT_TYPE, id: fileID }, wired);

    return info === null || shortID === null
      ? null
      : { shortID, name: info.name, mediaType: info.mediaType, bytes: info.bytes };
  };

  const keeping = buildNixieNotebook({ assistantActorID: actors.assistant.id });
  const telling = time({ zone: options.zone });

  const remembering = memory({
    search: options.search.for(MEMORY_SEARCH_OWNER.owner),
    isOwner: (actor) => actor.id === actors.owner.id,
  });

  const coding = buildCodeFeature({
    runner: options.codeRunner ?? undefined,
    deliver: inbox.deliverFrom('code'),
    clock: options.clock,
    homeThreadID: CONVERSATION_THREAD_ID,
  });

  return {
    held,
    inbox,
    instructing,
    skilling,
    reminding,
    keeping,
    telling,
    remembering,
    coding,
    surfaceOptions,
    readMessageFile,
    features: [
      inbox.feature,
      skilling.feature,
      keeping,
      remembering,
      instructing.feature,
      telling,
      reminding.feature,
      coding,
    ] as const,
  };
}
