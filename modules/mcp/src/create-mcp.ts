import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { Clock, HealthCheck } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import type { CallParts, WaitingAsk } from './call/types.ts';
import { toolsChanged } from './changes/tools-changed.ts';
import { MCP_KINDS, SERVER_SHORT_ID_PREFIX, SERVER_SUBJECT_TYPE } from './constants.ts';
import { makeOfferPicker } from './corrections/make-offer-picker.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildFindSignIn } from './operations/build-find-sign-in.ts';
import { buildListServers } from './operations/build-list-servers.ts';
import { buildSignIn } from './operations/build-sign-in.ts';
import { buildToolLister } from './servers/build-tool-lister.ts';
import { createServerList } from './servers/create-server-list.ts';
import { findTrouble } from './servers/find-trouble.ts';
import { makeServerFeatures } from './servers/make-server-features.ts';
import { pickServerIssues } from './servers/pick-server-issues.ts';
import { buildSignInHooks } from './sign-in/build-sign-in-hooks.ts';
import { buildServerFeature } from './tools/build-server-feature.ts';
import type { MCPScope, ToolCorrections } from './types.ts';

export interface MCPSettings {
  // How long a server may take to list its tools. 10 when left out.
  readonly listingTimeoutSeconds?: number;

  // How much of a text reply a caller reads. 100,000 when left out.
  readonly resultTextChars?: number;

  // The user's corrections of what tools say of themselves. None when left out.
  readonly toolOverrides?: ToolCorrections;
}

export interface MCPOptions {
  // Who may use the tools of the servers, by the caller names of the capabilities table.
  readonly usableBy: readonly string[];

  // Times each listing and each call.
  readonly clock: Clock;

  // Where each sign-in site sends the user's browser back to, or null while nixie has no web address.
  readonly returnURL: string | null;

  // What the user set. Each has a default.
  readonly settings?: MCPSettings;

  // The origins on nixie's own machine that other work may reach, such as a model's. A server at one is
  // refused. None when left out.
  readonly localOrigins?: readonly string[];
}

// The MCP servers that the user connected. Each is a feature that this one brings while nixie runs.
export function createMCP(options: MCPOptions) {
  const clock = options.clock;
  const settings = options.settings ?? {};
  const pickOffer = makeOfferPicker(settings.toolOverrides ?? {});
  const list = createServerList(new Set(options.localOrigins));

  const kit = defineFeature<object>()({
    name: 'mcp',

    // A forget would leave the sign-in behind, so a server is disconnected instead.
    subjects: {
      server: { shortIDPrefix: SERVER_SHORT_ID_PREFIX, forget: 'never' },
      listing: { shortIDPrefix: 'mls', forget: 'never' },
    },
    migrations: [],
    uses: {
      signIns: secrets.signIns.use<MCPScope>({ type: 'sign-in', ...buildSignInHooks(list) }),
      keys: secrets.use({ type: 'server-key' }),
      messages: threads.messages.use({ 'tools-changed': toolsChanged }),
      files: files.use(),
    },
  });

  const signIns = kit.uses.signIns;
  const serverSecrets = { keys: kit.uses.keys, signIns };

  const writeAsk = kit.port(async (tx, asked: WaitingAsk): Promise<void> => {
    await tx.append({
      kind: MCP_KINDS.callAsked,
      subject: { type: SERVER_SUBJECT_TYPE, id: asked.serverID },
      payload: { actionID: asked.actionID, ask: asked.ask === null ? null : { ...asked.ask } },
    });
  });

  const callParts: CallParts = {
    secrets: serverSecrets,
    files: kit.uses.files,
    clock,
    textChars: settings.resultTextChars ?? 100_000,
    pickOffer,
    findTrouble: (id) => findTrouble(list.findByID(id), list.times, clock.now()),
    findServer: list.findByID,
    waitForListing: (id, signal) => list.waitForListing(id, clock, signal),
    findAsk: list.findAsk,
    writeAsk,
  };

  const lister = buildToolLister({
    list,
    secrets: serverSecrets,
    news: { messages: kit.uses.messages, pickOffer },
    clock,
    listingMs: (settings.listingTimeoutSeconds ?? 10) * 1000,
  });

  const feature = kit.feature({
    about: 'connect, sign in to, list and remove outside tool servers.',
    operations: {
      'mcp.connect': kit.operation(buildConnect(list, serverSecrets)),
      'mcp.find-sign-in': kit.operation(buildFindSignIn(list, clock)),
      'mcp.sign-in': kit.operation(buildSignIn(list, { signIns, returnURL: options.returnURL })),
      'mcp.disconnect': kit.operation(buildDisconnect(list, serverSecrets)),
      'mcp.list-servers': kit.operation(buildListServers(list, pickOffer, options.returnURL)),
    },
    features: makeServerFeatures(list, (server) => buildServerFeature(server, callParts)),
    usableBy: options.usableBy,
    inMemory: [list.projection],
    workers: [kit.worker(lister)],
  });

  const check: HealthCheck = {
    part: 'tool-servers',
    weight: 'advice',
    explains: ['mcp.list-tools'],
    check: () => Promise.resolve(pickServerIssues(list.list())),
  };

  return { feature, check };
}
