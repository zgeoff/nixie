// Globs are root-relative, as `git ls-files` prints them, and match with Bun.Glob. A feature owns
// the folders and files its globs name, and its journey file.

// A path that one of these globs matches counts as no change, even where a feature's glob
// matches it too.
export const ignoredPaths = [
  // 1. No runtime effect: prose, tests, spikes and suites. Never `**/*.md`: nixie reads its
  //    definitions' markdown at run time.
  'docs/**',
  '**/README.md',
  '**/CHANGELOG.md',
  'AGENTS.md',
  'CLAUDE.md',
  '**/LICENSE',
  '**/*.test.ts',
  '**/*.test.tsx',
  'research/**',
  '{modules,guests,adapters}/*/evals/**',

  // The braces also match the deleted files of the removed root e2e workspace, whose verify CLI and
  // helpers moved to `verify/` and each app's `test-utils`, which map as core paths, and of the
  // removed integration workspace, whose suites and helpers moved beside the modules that wire them.
  '{e2e,apps/*/e2e,integration}/**',

  // 2. Build, lint, CI and editor wiring, which Bun never reads when it runs the source.
  '**/tsconfig*.json',
  '**/turbo.json',
  'bunfig.toml',
  'bunfig.imp.toml',
  'rig.config.ts',
  'chex.config.ts',
  'knip.json',
  '.oxlintrc.json',
  '.oxfmtrc.json',
  '.formatignore',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  '.gitleaks.toml',
  '.git-blame-ignore-revs',
  '.dockerignore',
  '.env.example',
  'commitlint.config.js',
  'lefthook.yml',
  'audit-ignores.json',
  'socket.yml',
  'review.json',
  'renovate.json',

  // Skills, except the verify skill's own files, which hold each journey: a feature lists its
  // journey file in its paths, and an ignore glob would override that.
  '.agents/skills/[!v]*/**',
  '.agents/skills/verify/SKILL.md',
  '.agents/skills/verify/references/{edit-the-skill,exit-codes,features,preview-setup,prod-check,publish}.md',
  '.claude/**',
  '.codex/**',
  '.github/**',
  'scripts/**',

  // 3. The files that Renovate (the root catalog, the lock file, the Bun pin) and release-please
  //    (each package's version, the manifest) change. A dependency bump merges on green CI, and
  //    the verify workflow skips the release pull request.
  '**/package.json',
  'bun.lock',
  '.bun-version',
  '.release-please-manifest.json',
  'release-please-config.json',

  // 4. Code that no journey runs: the backup job, the imp sandbox adapter, the code guest, the
  //    tests' mock network, source that only a test imports, and the deployment recipes.
  'apps/backup-job/**',
  'adapters/sandbox-imp/**',
  'libs/mock-server/**',
  'modules/definitions/src/change/rules-change-proposed-codec.ts',
  'guests/code/**',
  'modules/calls/src/record/call-turn-timed-codec.ts',
  'modules/credentials/src/file/secrets-entry-names-match.ts',
  'modules/definitions/src/seed/read-snapshot-tool-effects.ts',
  'modules/definitions/src/utils/format-zoned-iso.ts',
  'modules/memory/src/memory/memory-rated-codec.ts',
  'modules/memory/src/typed/is-typed-yes.ts',
  'deploy/**',

  // 5. Test doubles, suites and fixtures that only tests load. Never the test helpers of a package
  //    that the server's test build or the harness bundles: a change to one changes the app a
  //    journey drives. A new package's test helpers stay unmapped until you choose.
  'modules/{api,budgets,compaction,connections,devices,models,notebook,ops,phone,prompts,proposals,reminders,sessions,skills,spend,tools,triggers,turn-inputs}/src/test-utils/**',
  'adapters/{connector-google,definitions-repo-github,encoder-onnx,image-gemini,image-openai,phone-twilio,rates-frankfurter,sandbox-imp,search-kagi,skill-source-github,speech-gpt-live,spend-model-gateway}/src/test-utils/**',
  'guests/{codex,computer,conversation}/src/test-utils/**',
  'libs/{async,clock,contract,db,logger,periods,retry,secret-scan,task-control,wire}/src/test-utils/**',
  '{modules,adapters}/*/src/mocks/**',
  'modules/*/src/*-test-record-kind.d.ts',
  'modules/memory/src/{evals,fixtures}/**',
  'guests/conversation/src/sdk-contract/**',
  'libs/wire/{backup,turn-input}-formats/**',

  // 6. Types that Bun erases, and the scripts and files that generate or check what CI publishes.
  'guests/codex/src/protocol/**',
  'libs/contract/{openapi.json,accepted-breaks.txt}',
  'libs/contract/src/{contract/build-openapi-document,run-openapi-document}.ts',
  'libs/db/src/run-*.ts',
  'libs/db/src/migration/{read-built-tables,render-migration-notes,render-table-types}.ts',
  'libs/secret-scan/src/{rule-build/**,run-rule-build.ts,run-rule-check.ts}',
  'modules/definitions/definitions-manifest.schema.json',
  'modules/definitions/src/{run-manifest-json-schema,run-task-yaml-samples}.ts',
  'modules/definitions/src/skill/build-manifest-json-schema.ts',
  'modules/definitions/src/runtime-task/write-task-yaml-samples.ts',
  'modules/policy/definitions-*.schema.json',
  'modules/policy/src/{budget/build-budgets-json-schema,rule/build-rules-json-schema}.ts',
  'apps/server/src/run-policy-json-schemas.ts',
] as const;

// The code under every turn, the app's wiring and the harness: a change here runs only the smoke
// journeys. Name each package here or in a feature, never with a glob over every package, so a new
// package stays unmapped until you choose its features.
const corePaths = [
  // the harness, which writes each journey's config and scripted replies
  'verify/src/verify/harness/**',

  // the preview recipe that the `preview` target runs
  'preview/**',

  // global declarations that every package compiles against
  'bun-serve-options.d.ts',
  'nixie-test-build.d.ts',

  'apps/server/**',
  'apps/web/**',
  'modules/{actions,api,backup,budgets,compaction,connectors,credentials,log,models,ops,prompts,proposals,reminders,sandbox,sessions,tasks,tools,triggers,turn-inputs}/**',
  'libs/{async,clock,contract,db,egress,logger,periods,retry,secret-scan,testing,wire}/**',
  'guests/{conversation,codex}/**',
] as const;

// The conversation's status line and its events block, and a job run's blocks, render through these
// files, so the chat turn and the task pages that show a run read them too.
const connectionStatus = 'apps/server/src/connection/**';

// Each group names a feature's own folders inside the core paths too, such as its web components
// and its API routes: a change there runs that feature's journeys as well as the smoke journeys.
const policy = [
  'modules/policy/**',
  'modules/api/src/{approval,proposal}/**',
  'apps/server/src/proposal/**',
] as const;

const rules = ['modules/api/src/rule/**', 'apps/server/src/rule/**'] as const;

const memory = [
  'modules/memory/**',
  'adapters/encoder-onnx/**',
  'modules/api/src/{kept,memory,moment}/**',
  'apps/web/src/memory/**',
  'apps/web/src/components/{make-memory-item-renderer,memory-*,moment-*,pinned-core-panel}.tsx',
] as const;

const definitions = ['modules/definitions/**', 'adapters/definitions-repo-github/**'] as const;

const tasks = [
  'apps/server/src/task/**',
  'apps/web/src/task/**',
  'apps/web/src/components/{ended-tasks,task-*,worker-line}.tsx',
  'apps/web/src/routes/{tasks.$taskID,tasks.ended,tasks.index}.tsx',
] as const;

const coding = [
  'modules/coding/**',
  'adapters/coding-atc/**',
  'apps/server/src/coding/**',
  'apps/web/src/coding/**',
  ...tasks,
] as const;

// What decides whether a feature is on: the switch, the config section, and the parts that the
// switch tags
const featureSwitch = [
  'apps/server/src/feature/list-features-on.ts',
  'apps/server/src/deployment/deployment-config-schema.ts',
  'apps/server/config.schema.json',
  buildPartGlob('front-part-declarations,work-part-declarations'),
] as const;

// What the spending feature is made of: its module, the hold list of the tasks it fills, the plan
// login of the models, the answers of the API while it is off, the
// server's spend inputs and the web client's spending page
const spend = [
  'modules/spend/**',
  'modules/tasks/src/gate/hold-sources.ts',
  'modules/models/src/codex/plan-login.ts',
  'modules/api/src/session/{create-spend-off-procedures,create-host-spend-off-procedures}.ts',
  'apps/server/src/spend/**',
  'apps/web/src/spend/**',
  'apps/web/src/components/spend-*.tsx',
  'apps/web/src/routes/spend.tsx',
] as const;

const calls = [
  'modules/calls/**',
  'adapters/speech-gpt-live/**',
  'apps/server/src/call/**',
  buildPartGlob('calls-part-declarations,start-calls-part,harness-speech'),
  'apps/web/src/{call,microphone}/**',
  'apps/web/src/routes/call.tsx',

  // the call screen's journey checks that the call bar stays on the tasks page
  ...tasks,
] as const;

const devices = [
  'modules/devices/**',
  'modules/api/src/device/**',
  'modules/connectors/src/render/**',
  'modules/connectors/src/entries/web/**',
  'guests/render/**',
  buildPartGlob('build-device-fetch,devices-part-declarations,start-render-part'),
  'apps/web/src/device/**',
  'apps/web/src/routes/{add-device,device,device-view}.tsx',
] as const;

const images = [
  'adapters/image-gemini/**',
  'adapters/image-openai/**',
  'modules/api/src/image/**',
  'modules/connectors/src/{entries/image,image}/**',
  buildPartGlob('build-image-providers,image-provider-api,start-images-part'),
  'apps/web/src/image/**',
  'apps/web/src/components/{attached-images,image-*,message-image,message-images}.tsx',
  'apps/web/src/routes/images.tsx',
] as const;

const search = [
  'adapters/search-kagi/**',
  'modules/connectors/src/{entries/search,search}/**',
  buildPartGlob('start-search-part'),
] as const;

const google = [
  'modules/{google,connections}/**',
  'adapters/connector-google/**',
  'modules/api/src/connection/**',
  connectionStatus,
  'apps/server/src/google/**',
  buildPartGlob(
    'pick-watch-interval-ms,read-mail-html,start-connections-part,start-google-tools-part',
  ),
  'apps/web/src/connection/**',
  'apps/web/src/routes/settings.connections.*.tsx',
] as const;

const mcp = [
  'modules/mcp/**',
  'modules/api/src/session/{create-host-mcp-off-procedures,create-mcp-off-procedures}.ts',
  buildPartGlob('start-mcp-part'),
  'apps/server/src/feature/fill-proposal-kinds.ts',
  'apps/web/src/mcp/**',
  'apps/web/src/routes/settings.mcp.tsx',
] as const;

const computer = [
  'guests/computer/**',
  'modules/api/src/computer/**',
  'modules/connectors/src/{entries/computer,computer}/**',
  'apps/server/src/computer/**',
  buildPartGlob('start-computer-part'),
  'apps/web/src/computer/**',
  'apps/web/src/components/computer-view.tsx',
  'apps/web/src/routes/computer.tsx',
] as const;

// the guest that fetches each page the assistant opens and each package a device loads, the tools
// that call it, and the trust it checks first
const fetch = [
  'guests/fetch/**',
  'modules/connectors/src/{entries/web,fetch,page,web}/**',
  buildPartGlob('start-web-fetch,start-web-fetch-part'),
  'apps/server/src/place/**',
  'modules/api/src/place/**',
] as const;

const notices = [
  'modules/channels/**',
  'adapters/push-webpush/**',
  'modules/api/src/push/**',
  'apps/server/src/channels/**',
  buildPartGlob('channels-part-declarations'),
  'apps/web/public/service-worker.js',
  'apps/web/src/push/**',
  'apps/web/src/routes/notices.tsx',
] as const;

const pause = [
  'apps/server/src/pause/**',
  'modules/api/src/{live,pause}/**',
  'apps/web/src/{live,pause}/**',
  'apps/web/src/components/pause-*.tsx',
] as const;

// The verify CLI's commands, its registry and its attach targets, which drive or read a running nixie
// and never shape it: the sign-in journey, which every other journey starts with, checks a change to
// them.
const driverPaths = ['verify/**'] as const;

// The globs each feature owns, before the smoke journeys take the core paths and every other
// feature's globs too.
const ownPaths = {
  'sign-in-enrol': driverPaths,
  'chat-turn': [
    connectionStatus,

    // the listener of the audio that the user drops into the conversation
    'adapters/audio-gemini/**',

    // the pages that the conversation page's navigation links, which no journey opens
    'apps/web/src/routes/{definitions,files,passkeys,reminders}.tsx',
  ],
  'memory-approval': [
    ...memory,

    // the checker that judges each memory the assistant proposes, and the card that shows it
    'modules/sessions/src/{checker,entries/checker}/**',
    'apps/web/src/approval/**',
    'apps/web/src/routes/{memory,moments,moments_.$momentID}.tsx',
  ],
  'policy-proposal': [...policy, 'apps/web/src/approval/**', 'apps/web/src/routes/proposals.tsx'],
  'rule-condition': [
    ...policy,
    ...rules,
    ...definitions,
    'apps/web/src/mandate/**',
    'apps/web/src/routes/mandates.tsx',
  ],
  'rule-conflicts': [
    ...policy,
    ...rules,
    'apps/web/src/rule/**',
    'apps/web/src/routes/rules.tsx',

    // the Approvals page, which holds the link to the rules page
    'apps/web/src/routes/proposals.tsx',
  ],
  'places-page': [
    'modules/policy/src/entries/place/**',
    'apps/server/src/place/**',
    'modules/api/src/place/**',
    'apps/web/src/place/**',
    'apps/web/src/routes/places.tsx',
  ],
  'task-control': ['libs/task-control/**', ...tasks, connectionStatus],
  'coding-session': coding,
  'coding-supervision': coding,
  'coding-off': [...coding, ...featureSwitch],
  'call-hand-off': calls,
  'call-screen': calls,
  'call-device-show': [...calls, ...devices],
  'device-view': devices,
  'mail-wake': ['modules/mail/**', 'adapters/mailhost-fastmail/**', 'apps/server/src/mail/**'],
  'mail-off': [
    'modules/mail/**',
    'adapters/mailhost-fastmail/**',
    'apps/server/src/mail/**',
    ...featureSwitch,
  ],
  'vault-page': [
    'modules/vault/**',
    'apps/server/src/vault/**',
    'apps/web/src/vault/**',
    'apps/web/src/routes/vault.tsx',
  ],
  'wallet-card': [
    'modules/vault/**',
    'modules/wallet/**',
    'apps/server/src/vault/**',
    'apps/server/src/wallet/**',
    'apps/web/src/vault/**',
    'apps/web/src/routes/vault.tsx',
  ],
  'wallet-pay': [
    'modules/vault/**',
    'modules/wallet/**',
    'apps/server/src/vault/**',
    'apps/server/src/wallet/**',
    'guests/computer/**',
    ...computer,
  ],
  'vault-sign-in': [
    'modules/vault/**',
    'apps/server/src/vault/**',
    'guests/computer/**',
    ...computer,
  ],
  'vault-sign-up': [
    'modules/vault/**',
    'apps/server/src/vault/**',
    'guests/computer/**',
    ...computer,
  ],
  'phone-text': ['modules/phone/**', 'adapters/phone-twilio/**', 'apps/server/src/phone/**'],
  drawing: images,
  'images-page': images,
  'notebook-pages': [
    ...memory,
    'modules/notebook/**',
    'modules/api/src/notebook/**',
    buildPartGlob('start-notebook-part'),
    'apps/web/src/notebook/**',
    'apps/web/src/components/{note-*,notebook-*}.tsx',
    'apps/web/src/routes/notebook{,.$note,.index,.check}.tsx',
  ],
  'google-connections': google,
  'google-off': google,
  'calls-off': calls,
  'devices-off': devices,
  'search-images-off': [...search, ...images],
  'gmail-tools': google,
  'gmail-wake': google,
  'calendar-tools': google,
  'drive-tools': google,
  'conversation-reset': [
    'apps/server/src/erasure/**',
    'apps/server/src/server/{build-server-reset,make-stop-work}.ts',
    'apps/server/src/cli/create-reset-commands.ts',
  ],
  'device-in-browser': devices,
  'device-screen': devices,
  'device-layout': [...devices, ...fetch],
  'admin-page': [
    ...google,
    'modules/api/src/admin/**',
    'apps/server/src/admin/**',
    'apps/web/src/admin/**',
    'apps/web/src/routes/admin.tsx',
  ],
  'notices-page': notices,
  'mcp-servers': mcp,
  'mcp-off': mcp,
  'live-updates': pause,
  'job-skills': [
    'modules/skills/**',
    'adapters/skill-source-github/**',
    'apps/server/src/skill/**',
    ...definitions,
  ],
  'task-skills': [
    'modules/skills/**',
    'apps/server/src/skill/**',
    'modules/tasks/src/task/start/**',
    'modules/tasks/src/lease/{build-runner-start-tool,build-task-start-tool,types}.ts',
    'modules/tasks/src/runner/{build-sandbox-start-input,sandbox-start-schema}.ts',
    'modules/sessions/src/task/read-started-run.ts',
  ],
  'spend-routes': [
    ...spend,
    'apps/model-gateway/**',
    'adapters/spend-model-gateway/**',
    'adapters/rates-frankfurter/**',
  ],
  'spend-off': [...spend, ...featureSwitch],
  'computer-browser': computer,
  'computer-shell': computer,
  'computer-screen': computer,
  'computer-watch': [...computer, ...images],
  'computer-off': computer,
  'trusted-places': [...computer, ...fetch],
  'place-trust-card': [
    ...computer,
    ...fetch,
    'apps/web/src/approval/**',
    'apps/web/src/conversation/**',
  ],
} as const satisfies Record<string, readonly string[]>;

type FeatureName = keyof typeof ownPaths;

// The journeys that run for a change to the core paths or to any feature's files: together they
// show that the app starts, a turn runs, and a held call reaches the page.
export const smokeFeatures = [
  'sign-in-enrol',
  'chat-turn',
  'policy-proposal',
] as const satisfies readonly FeatureName[];

// The sign-in journey alone checks the verify CLI, so the smoke journeys leave its paths out.
const everyOwnPath = [
  ...new Set(
    Object.entries(ownPaths)
      .filter(([name]) => name !== 'sign-in-enrol')
      .flatMap(([, paths]) => paths),
  ),
];

interface FeatureFiles {
  readonly paths: readonly string[];
}

export function buildFeatureFiles(name: FeatureName): FeatureFiles {
  const isSmoke = smokeFeatures.some((smokeName) => smokeName === name);
  const smokePaths = isSmoke ? [...corePaths, ...everyOwnPath] : [];

  return {
    paths: [
      ...new Set([
        ...ownPaths[name],
        ...smokePaths,
        `.agents/skills/verify/references/feature-${name}.md`,
      ]),
    ],
  };
}

function buildPartGlob(names: string): string {
  return `apps/server/src/part/{${names}}.ts`;
}
