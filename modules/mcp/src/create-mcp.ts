import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { toolsChanged } from './changes/tools-changed.ts';
import { toolsListed } from './changes/tools-listed.ts';
import { SERVER_SHORT_ID_PREFIX } from './constants.ts';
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
import type { MCPLimits, MCPScope } from './types.ts';

export interface MCPOptions {
  // Who may use the tools of the servers, by the caller names of the capabilities table.
  readonly usableBy: readonly string[];

  // Times each listing and each call.
  readonly clock: Clock;

  // The thread where the user reads which tools a server changed.
  readonly news: { readonly threadID: string };

  // Where each sign-in site sends the user's browser back to, or null while nixie has no web address.
  readonly returnURL: string | null;

  // 10 seconds and 100,000 characters when left out.
  readonly limits?: MCPLimits;
}

const DEFAULT_LIMITS: MCPLimits = { listingMs: 10_000, textChars: 100_000 };

// The MCP servers that the user connected. Each is a feature that this one brings while nixie runs.
export function createMCP(options: MCPOptions) {
  const clock = options.clock;
  const limits = options.limits ?? DEFAULT_LIMITS;
  const list = createServerList();

  const kit = defineFeature<object>()({
    name: 'mcp',

    // A forget would leave the key behind, so a server is disconnected instead.
    subjects: {
      server: { shortIDPrefix: SERVER_SHORT_ID_PREFIX, neverForgotten: true },
      listing: { shortIDPrefix: 'mls', neverForgotten: true },
    },
    migrations: [],
    uses: {
      keys: secrets.use({ type: 'key' }),
      signIns: secrets.signIns.use<MCPScope>({ type: 'sign-in', ...buildSignInHooks(list) }),
      messages: threads.messages.use({
        'tools-listed': toolsListed,
        'tools-changed': toolsChanged,
      }),
      files: files.use(),
    },
  });

  const keys = kit.uses.keys;
  const signIns = kit.uses.signIns;
  const seals = { keys, signIns };

  const listFeatures = makeServerFeatures(list, (server) =>
    buildServerFeature(server, {
      seals,
      files: kit.uses.files,
      clock,
      limits,
      findTrouble: (id) => findTrouble(list.findByID(id), list.times),
    }),
  );

  const lister = buildToolLister({
    list,
    seals,
    news: { messages: kit.uses.messages, threadID: options.news.threadID },
    clock,
    listingMs: limits.listingMs,
  });

  const feature = kit.feature({
    about: 'see which outside tool servers {{ owner.name }} has connected.',
    operations: {
      'mcp.connect': kit.operation(buildConnect(list, { keys, signIns })),
      'mcp.find-sign-in': kit.operation(buildFindSignIn(list, clock)),
      'mcp.sign-in': kit.operation(buildSignIn(list, { signIns, returnURL: options.returnURL })),
      'mcp.disconnect': kit.operation(buildDisconnect(list, { keys, signIns })),
      'mcp.list-servers': kit.operation(buildListServers(list, options.returnURL)),
    },
    features: listFeatures,
    usableBy: options.usableBy,
    inMemory: [list.projection],
    workers: [kit.worker(lister)],
  });

  return { feature };
}
