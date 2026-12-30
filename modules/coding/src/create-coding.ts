import { defineFeature } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildConnect } from './connection/build-connect.ts';
import { buildDisconnect } from './connection/build-disconnect.ts';
import { CODING_KINDS, DEFAULT_TOOL_WAIT_MS, DEFAULT_WAKES } from './constants.ts';
import { buildClose } from './end/build-close.ts';
import { buildForget } from './end/build-forget.ts';
import { buildStop } from './end/build-stop.ts';
import { runWantedStops } from './end/run-wanted-stops.ts';
import { createFollower } from './follow/create-follower.ts';
import { buildChoose } from './input/build-choose.ts';
import { buildMessage } from './input/build-message.ts';
import { buildSteer } from './input/build-steer.ts';
import { buildFindSessions } from './read/build-find-sessions.ts';
import { buildList } from './read/build-list.ts';
import { buildOpen } from './read/build-open.ts';
import { buildReadService } from './read/build-read-service.ts';
import { buildRead } from './read/build-read.ts';
import { buildWatch } from './read/build-watch.ts';
import { readWork } from './read/read-work.ts';
import { CODING_MIGRATIONS } from './schema/coding-migrations.ts';
import { buildStart } from './start/build-start.ts';
import { historyProjection } from './state/history-projection.ts';
import { messagesProjection } from './state/messages-projection.ts';
import { questionsProjection } from './state/questions-projection.ts';
import { readService } from './state/read-service.ts';
import { roundsProjection } from './state/rounds-projection.ts';
import { serviceProjection } from './state/service-projection.ts';
import { sessionsProjection } from './state/sessions-projection.ts';
import { sessionHappened } from './telling/session-happened.ts';
import type { CodingOptions, CodingParts, CodingScope, CodingTables } from './types.ts';

const FOLLOW_EVERY_MS = 1000;
const FOLLOW_BACK_OFF = { first: 1000, longest: 300_000 };
const LET_GO_EVERY_MS = 10 * 60_000;

// Sessions in the one outside coding service that you connect. nixie starts them or joins them, saves
// what each one says and tells whoever works with it. The agent, its workspace and its transcript stay
// in the service.
export function createCoding(options: CodingOptions) {
  const kit = defineFeature<CodingTables>()({
    name: 'coding',
    subjects: {
      // Only coding.forget erases one.
      session: { shortIDPrefix: 'cse', forget: 'never' },

      // coding.disconnect ends it.
      service: { shortIDPrefix: 'csv', forget: 'never' },
    },
    migrations: CODING_MIGRATIONS,
    uses: {
      keys: secrets.use({ type: 'service-key' }),
      threads: threads.messages.use({ happened: sessionHappened }),
    },
  });

  const parts: CodingParts = {
    service: options.service,
    settings: {
      toolWaitMs: DEFAULT_TOOL_WAIT_MS,
      wakeStarted: DEFAULT_WAKES.started,
      wakeJoined: DEFAULT_WAKES.joined,
      ...options.settings,
    },
    keys: kit.uses.keys,
    threads: kit.uses.threads,
    wakeLimit: options.wakeLimit,
    readRecord: options.readRecord,
  };

  const follower = createFollower(parts);

  const follow = kit.worker({
    name: 'follow',
    everyMs: FOLLOW_EVERY_MS,
    backOffMs: FOLLOW_BACK_OFF,
    wakesOn: { kinds: [CODING_KINDS.bound, CODING_KINDS.happened, CODING_KINDS.messageSent] },

    // The session works on in a pause, so what it says still comes in.
    runsWhileHeld: 'only-a-pause',
    reaches: readServiceReach,
    work: follower.follow,
  });

  const letGo = kit.worker({
    name: 'let-go',
    everyMs: LET_GO_EVERY_MS,
    wakesOn: { kinds: [CODING_KINDS.stopWanted, CODING_KINDS.bound] },
    runsWhileHeld: 'only-a-pause',
    work: runWantedStops,
  });

  const feature = kit.feature({
    about: 'start, join, steer and read sessions in which a coding agent works on a repository.',
    operations: {
      'coding.connect': kit.operation(buildConnect(parts)),
      'coding.disconnect': kit.operation(buildDisconnect(parts)),
      'coding.start': kit.operation(buildStart(parts)),
      'coding.steer': kit.operation(buildSteer(parts)),
      'coding.choose': kit.operation(buildChoose(parts)),
      'coding.message': kit.operation(buildMessage(parts)),
      'coding.stop': kit.operation(buildStop(parts)),
      'coding.close': kit.operation(buildClose()),
      'coding.forget': kit.operation(buildForget()),
      'coding.read': kit.operation(buildRead(parts)),
      'coding.find-sessions': kit.operation(buildFindSessions(parts)),
      'coding.list': kit.operation(buildList()),
      'coding.watch': kit.operation(buildWatch()),
      'coding.read-service': kit.operation(buildReadService()),
      'coding.open': kit.operation(buildOpen()),
    },
    projections: [
      kit.projection(serviceProjection),
      kit.projection(sessionsProjection),
      kit.projection(historyProjection),
      kit.projection(messagesProjection),
      kit.projection(questionsProjection),
      kit.projection(roundsProjection),
    ],
    workers: [follow, letGo],
  });

  return { feature, readWork: kit.readPort((tx) => readWork(tx)) };
}

// The connect action stands in for your answer each time the worker goes to the service.
async function readServiceReach(tx: ReadTx<CodingScope>) {
  const service = await readService(tx);

  if (service === null) {
    return [];
  }

  const range = service.within === null ? {} : { within: service.within };

  return [{ origin: service.origin, ...range, coveredBy: service.connectedBy }];
}
