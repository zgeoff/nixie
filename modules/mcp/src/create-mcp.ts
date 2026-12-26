import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { Clock, WiredRead } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import type { CallParts, WaitingAsk } from './call/types.ts';
import { toolsChanged } from './changes/tools-changed.ts';
import { toolsListed } from './changes/tools-listed.ts';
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
import { buildSignInHooks } from './sign-in/build-sign-in-hooks.ts';
import { buildServerFeature } from './tools/build-server-feature.ts';
import { pickPlaceKinds } from './tools/pick-place-kinds.ts';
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

  // The thread where the user reads which tools a server changed.
  readonly news: { readonly threadID: string };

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
      messages: threads.messages.use({
        'tools-listed': toolsListed,
        'tools-changed': toolsChanged,
      }),
      files: files.use(),
    },
  });

  const signIns = kit.uses.signIns;

  const writeAsk = kit.port(async (tx, asked: WaitingAsk): Promise<void> => {
    await tx.append({
      kind: MCP_KINDS.callAsked,
      subject: { type: SERVER_SUBJECT_TYPE, id: asked.serverID },
      copies: [],
      payload: { actionID: asked.actionID, ask: asked.ask === null ? null : { ...asked.ask } },
    });
  });

  const callParts: CallParts = {
    signIns,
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
    signIns,
    news: { messages: kit.uses.messages, threadID: options.news.threadID, pickOffer },
    clock,
    listingMs: (settings.listingTimeoutSeconds ?? 10) * 1000,
  });

  const feature = kit.feature({
    about: 'see which outside tool servers {{ owner.name }} has connected.',
    operations: {
      'mcp.connect': kit.operation(buildConnect(list, signIns)),
      'mcp.find-sign-in': kit.operation(buildFindSignIn(list, clock)),
      'mcp.sign-in': kit.operation(buildSignIn(list, { signIns, returnURL: options.returnURL })),
      'mcp.disconnect': kit.operation(buildDisconnect(list, signIns)),
      'mcp.list-servers': kit.operation(buildListServers(list, pickOffer, options.returnURL)),
    },
    features: makeServerFeatures(list, (server) => buildServerFeature(server, callParts)),
    usableBy: options.usableBy,
    inMemory: [list.projection],
    workers: [kit.worker(lister)],
  });

  return {
    feature,

    // The kinds of place that a server's tool goes to when it changes something, or null for any other
    // tool. The servers are in memory, so it reads nothing through wired.
    readPlaceKinds: (_wired: WiredRead, tool: string): readonly string[] | null =>
      pickPlaceKinds(list, pickOffer, tool),
  };
}
