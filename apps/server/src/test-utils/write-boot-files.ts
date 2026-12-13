import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stubSopsPath } from '@heynixie/credentials/test-utils';
import type { LogLevel } from '@heynixie/logger';
import { readStarterRulesText } from '@heynixie/policy/test-utils';

export interface BootFiles {
  readonly dataDir: string;
  readonly configPath: string;
  readonly manifestPath: string;
  readonly sopsPath: string;

  readonly deploymentKey: string;
}

interface BootTaskDefinition {
  readonly id: string;

  // the text of task.yaml
  readonly yaml: string;

  // the text of instructions.md
  readonly instructions: string;
}

interface BootSkill {
  readonly name: string;
  readonly description: string;

  // the text under the frontmatter of SKILL.md
  readonly body: string;

  // the tools whose calls show the skill first
  readonly coveredTools?: readonly string[];
}

export interface TestImpd {
  readonly url: string;
  readonly token: string;

  // each image key's reference, pinned by digest
  readonly manifest: Readonly<Record<string, string>>;
}

export interface BootFileExtras {
  readonly config: readonly string[];

  readonly secrets: readonly string[];

  readonly definitions?: readonly string[];

  readonly logLevel?: LogLevel;

  readonly sandboxAdapter?: 'imp' | 'test';

  // a real impd that the imp adapter reaches, and the sandbox manifest whose images it holds or can
  // pull; left out, the config names an impd that no test runs and a manifest of made-up digests
  readonly impd?: TestImpd;

  // the definitions carry the starter rules, which a test then approves
  readonly hasStarterRules?: boolean;

  // task definitions that the first seed reads, which put the definitions at format 4
  readonly taskDefinitions?: readonly BootTaskDefinition[];

  // skills that the first seed reads, which put the definitions at format 4 as well
  readonly skills?: readonly BootSkill[];

  // the text of a rules file beside the starter rules, for a test whose calls the starter rules ask about
  readonly extraRulesText?: string;

  readonly isBackupOn?: boolean;

  // the test build turns every feature on; a suite of a nixie with neither the computer nor the code
  // tool leaves their sections out
  readonly isComputerOff?: boolean;
  readonly isCodeOff?: boolean;
  readonly isGoogleOff?: boolean;
  readonly isDevicesOff?: boolean;
  readonly isMcpOff?: boolean;

  // the text of voice/voice.yaml, which puts the definitions at format 5
  readonly voiceYaml?: string;

  // `stored` names the conversation profile's key `stored:work-key`, which the admin page adds
  readonly modelCredential?: 'secrets-file' | 'sandbox-backend' | 'stored';

  // leaves the profiles' prices out, for a config that holds a spending gateway
  readonly isGatewayPriced?: boolean;

  // the context window of the conversation's profile, which sets where a compaction starts
  readonly conversationContextTokens?: number;

  // puts every profile on the Agent SDK harness, for a suite whose stand-in guest answers the turn
  // frames of the conversation guest; left out, the conversation and task roles run on the loop
  // harness
  readonly harness?: 'agent-sdk';

  // the crash harness's scripted guest answers each loop step's requests; left out, the loop guest
  // runs in each step's sandbox and sends its requests to the model URL
  readonly isLoopGuestScripted?: boolean;

  // the loop profile's image limit, which keeps the profile's default when left out
  readonly loopImages?: { readonly count: number; readonly bytes: number };

  // turns the loop profile's tool search on; left out, the profile sets `tool_search: false`, so
  // a scripted call of a deferred tool runs with no search first
  readonly isLoopToolSearch?: boolean;

  // the roles that run on an agent-sdk profile beside a loop conversation; left out, only the call
  // role does, because the loop harness serves no call role
  readonly agentSDKRoles?: readonly 'call'[];

  readonly roleModelURLs?: Readonly<Partial<Record<'call' | 'task', string>>>;

  readonly selectableModelURLs?: Readonly<Record<string, string>>;
}

export async function writeBootFiles(
  directory: string,
  modelURL: string,
  extras: BootFileExtras,
): Promise<BootFiles> {
  const dataDir = join(directory, 'data');
  const deploymentKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

  await mkdir(dataDir);

  await writeDefinitions(join(directory, 'definitions'), {
    hasStarterRules: extras.hasStarterRules ?? false,
    taskDefinitions: extras.taskDefinitions ?? [],
    voiceYaml: extras.voiceYaml ?? null,
    skills: extras.skills ?? [],
    extraRulesText: extras.extraRulesText ?? null,
  });

  await writeSecrets(join(directory, 'secrets.yaml'), deploymentKey, extras);
  await writeManifest(join(directory, 'sandbox-manifest.json'), extras);
  await writeStubSops(join(directory, 'sops'));

  await writeConfig(directory, [
    ...buildConfigLines(directory, modelURL, extras),
    ...(extras.definitions ?? []).map((line) => `  ${line}`),
    'sandbox:',
    `  adapter: ${extras.impd === undefined ? (extras.sandboxAdapter ?? 'test') : 'imp'}`,

    // a start stages a backup set at once, which copies both databases, so a test that does not ask
    // for backups keeps them off
    'backup:',
    `  enabled: ${String(extras.isBackupOn ?? false)}`,
    ...extras.config,
  ]);

  return {
    dataDir,
    configPath: join(directory, 'config.yaml'),
    manifestPath: join(directory, 'sandbox-manifest.json'),
    sopsPath: join(directory, 'sops'),
    deploymentKey,
  };
}

interface DefinitionsFiles {
  readonly hasStarterRules: boolean;
  readonly taskDefinitions: readonly BootTaskDefinition[];
  readonly voiceYaml: string | null;
  readonly skills: readonly BootSkill[];
  readonly extraRulesText: string | null;
}

async function writeDefinitions(definitionsDir: string, files: DefinitionsFiles): Promise<void> {
  const format =
    files.voiceYaml === null
      ? pickDefinitionsFormat(files.hasStarterRules, files.taskDefinitions, files.skills)
      : 5;

  await mkdir(definitionsDir);
  await writeFile(join(definitionsDir, 'nixie.yaml'), `format: ${String(format)}\n`);
  await writeFile(join(definitionsDir, 'persona.md'), 'You are nixie.\n');

  if (files.hasStarterRules) {
    await mkdir(join(definitionsDir, 'rules'));
    await writeFile(join(definitionsDir, 'rules', 'starter.yaml'), readStarterRulesText());

    if (files.extraRulesText !== null) {
      await writeFile(join(definitionsDir, 'rules', 'extra.yaml'), files.extraRulesText);
    }
  }

  if (files.voiceYaml !== null) {
    await mkdir(join(definitionsDir, 'voice'));
    await writeFile(join(definitionsDir, 'voice', 'voice.yaml'), files.voiceYaml);
  }

  for (const skill of files.skills) {
    const skillDir = join(definitionsDir, 'skills', skill.name);

    await mkdir(skillDir, { recursive: true });

    const covered = (skill.coveredTools ?? []).map((tool) => `  - ${tool}\n`).join('');

    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---\nname: ${skill.name}\ndescription: ${skill.description}\n${covered === '' ? '' : `covered-tools:\n${covered}`}---\n${skill.body}\n`,
    );
  }

  for (const definition of files.taskDefinitions) {
    const taskDir = join(definitionsDir, 'tasks', definition.id);

    await mkdir(taskDir, { recursive: true });
    await writeFile(join(taskDir, 'task.yaml'), definition.yaml);
    await writeFile(join(taskDir, 'instructions.md'), definition.instructions);
  }
}

// Tasks need format 4, and the starter rules need 3.
function pickDefinitionsFormat(
  hasStarterRules: boolean,
  taskDefinitions: readonly BootTaskDefinition[],
  skills: readonly BootSkill[],
): number {
  if (taskDefinitions.length > 0 || skills.length > 0) {
    return 4;
  }

  return hasStarterRules ? 3 : 2;
}

async function writeSecrets(
  path: string,
  deploymentKey: string,
  extras: BootFileExtras,
): Promise<void> {
  const lines = [
    `deployment_key: ${deploymentKey}`,

    // a real impd's token reaches the sops stand-in through the environment, never this file
    ...(extras.impd === undefined ? ['impd_token: impd-test-token'] : []),
    ...(extras.modelCredential === 'sandbox-backend' || extras.modelCredential === 'stored'
      ? []
      : ['model_credentials:', '  scripted: scripted-model-key']),
    ...extras.secrets,
  ];

  await writeFile(path, `${lines.join('\n')}\n`);
}

// A manifest of a feature that is off leaves that feature's image out, so a start that still needs
// the image refuses.
async function writeManifest(path: string, extras: BootFileExtras): Promise<void> {
  if (extras.impd !== undefined) {
    await writeFile(path, JSON.stringify(extras.impd.manifest));

    return;
  }

  const manifest = {
    conversation: `ghcr.io/example/nixie-conversation@sha256:${'c'.repeat(64)}`,
    fetch: `ghcr.io/example/nixie-fetch@sha256:${'f'.repeat(64)}`,
    ...(extras.isCodeOff === true
      ? {}
      : { code: `ghcr.io/example/nixie-code@sha256:${'d'.repeat(64)}` }),
    ...(extras.isComputerOff === true
      ? {}
      : { computer: `ghcr.io/example/nixie-computer@sha256:${'a'.repeat(64)}` }),
    render: `ghcr.io/example/nixie-render@sha256:${'b'.repeat(64)}`,
    loop: `ghcr.io/example/nixie-loop@sha256:${'9'.repeat(64)}`,
  };

  await writeFile(path, JSON.stringify(manifest));
}

async function writeStubSops(path: string): Promise<void> {
  await writeFile(path, `#!/bin/sh\nexec "${process.execPath}" "${stubSopsPath}" "$@"\n`);
  await chmod(path, 0o755);
}

async function writeConfig(directory: string, lines: readonly string[]): Promise<void> {
  await writeFile(join(directory, 'config.yaml'), `${lines.join('\n')}\n`);
}

function buildConfigLines(
  directory: string,
  modelURL: string,
  extras: BootFileExtras,
): readonly string[] {
  return [
    'server:',
    `  data_dir: ${join(directory, 'data')}`,
    '  hostname: 127.0.0.1',
    '  port: 0',
    `  secrets_file: ${join(directory, 'secrets.yaml')}`,
    ...(extras.logLevel === undefined ? [] : [`  log_level: ${extras.logLevel}`]),
    ...buildModelsLines(modelURL, extras),
    'imp:',
    `  url: ${extras.impd?.url ?? 'http://127.0.0.1:7070'}`,
    ...(extras.isComputerOff === true ? [] : ['computer: {}']),
    ...(extras.isCodeOff === true ? [] : ['code: {}']),
    ...(extras.isGoogleOff === true || extras.config.includes('google:') ? [] : ['google: {}']),
    ...(extras.isDevicesOff === true || extras.config.includes('devices:') ? [] : ['devices: {}']),
    ...(extras.isMcpOff === true || extras.config.includes('mcp:') ? [] : ['mcp: {}']),
    'definitions:',
    `  source: { kind: path, path: ${join(directory, 'definitions')} }`,
  ];
}

interface TestProfile {
  readonly id: string;
  readonly url: string;
  readonly credential: string;

  // the conversation's profile takes the context window and the image limit a test names
  readonly isConversation: boolean;

  // a selectable model's name, which an agent-sdk profile puts in its model ID
  readonly selectableName?: string;
}

// The conversation's profile, a profile for each role and selectable model a test names on the same
// harness, and on the loop harness an agent-sdk profile for the call role.
function buildModelsLines(modelURL: string, extras: BootFileExtras): readonly string[] {
  const roleModels = Object.entries(extras.roleModelURLs ?? {});
  const selectableModels = Object.entries(extras.selectableModelURLs ?? {});
  const isAgentSDK = extras.harness === 'agent-sdk';

  // A gateway prices each reply, so a profile behind one sets no prices.
  const priceLines =
    extras.isGatewayPriced === true
      ? []
      : [
          '      prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 }',
        ];

  const buildProfileLines = (profile: TestProfile): readonly string[] => {
    const contextTokens = profile.isConversation ? extras.conversationContextTokens : undefined;

    return isAgentSDK
      ? buildAgentSDKProfileLines(profile, priceLines, contextTokens)
      : buildLoopProfileLines(profile, extras, priceLines);
  };

  const directRoles = isAgentSDK
    ? []
    : (extras.agentSDKRoles ?? ['call']).filter(
        (role) => !roleModels.some(([named]) => named === role),
      );

  return [
    'models:',
    '  profiles:',
    ...buildProfileLines({
      id: 'scripted',
      url: modelURL,
      credential: pickConversationCredential(extras),
      isConversation: true,
    }),
    ...roleModels.flatMap(([role, url]) => {
      const profile = {
        id: `scripted-${role}`,
        url,
        credential: 'deployment:scripted',
        isConversation: false,
      };

      // the loop harness serves no call role
      return role === 'call'
        ? buildAgentSDKProfileLines(profile, priceLines)
        : buildProfileLines(profile);
    }),
    ...selectableModels.flatMap(([name, url]) =>
      buildProfileLines({
        id: `selectable-${name}`,
        url,
        credential: 'deployment:scripted',
        isConversation: false,
        selectableName: name,
      }),
    ),
    ...(directRoles.length === 0
      ? []
      : buildAgentSDKProfileLines(
          {
            id: 'scripted-direct',
            url: modelURL,
            credential: 'deployment:scripted',
            isConversation: false,
          },
          priceLines,
        )),
    '  roles:',
    '    conversation: scripted',
    ...roleModels.map(([role]) => `    ${role}: scripted-${role}`),
    ...directRoles.map((role) => `    ${role}: scripted-direct`),
    ...(selectableModels.length === 0 ? [] : ['  selectable:']),
    ...selectableModels.map(
      ([name]) =>
        `    ${name}: { profile: selectable-${name}, description: "The ${name} test model" }`,
    ),
  ];
}

function buildAgentSDKProfileLines(
  profile: TestProfile,
  priceLines: readonly string[],
  contextTokens?: number,
): readonly string[] {
  return [
    `    ${profile.id}:`,
    '      harness: agent-sdk',
    `      base_url: ${profile.url}`,
    `      credential: ${profile.credential}`,
    `      auth_header: ${profile.selectableName === undefined ? 'x-api-key' : 'bearer'}`,
    `      model: ${profile.selectableName === undefined ? 'claude-test-1' : `claude-${profile.selectableName}-test-model`}`,
    '      effort: low',
    ...(contextTokens === undefined ? [] : [`      context_tokens: ${String(contextTokens)}`]),
    ...priceLines,
  ];
}

// a window so wide that no test's transcript reaches a compaction
const loopWindowTokens = 10_000_000;

// The real loop guest asks the provider package for the profile's model, which lists only real
// model IDs, and the scripted guest reads none.
function buildLoopProfileLines(
  profile: TestProfile,
  extras: BootFileExtras,
  priceLines: readonly string[],
): readonly string[] {
  const conversation: Pick<BootFileExtras, 'conversationContextTokens' | 'loopImages'> =
    profile.isConversation ? extras : {};

  return [
    `    ${profile.id}:`,
    '      harness: loop',
    '      api: anthropic-messages',
    `      base_url: ${profile.url}`,
    `      credential: ${profile.credential}`,
    `      model: ${extras.isLoopGuestScripted === true ? 'claude-test-1' : 'claude-sonnet-5-5'}`,
    '      effort: low',
    `      context_window: ${String(conversation.conversationContextTokens ?? loopWindowTokens)}`,
    ...(conversation.loopImages === undefined
      ? []
      : [
          `      images: { count: ${String(conversation.loopImages.count)}, bytes: ${String(conversation.loopImages.bytes)} }`,
        ]),
    ...(extras.isLoopToolSearch === true ? [] : ['      tool_search: false']),
    ...priceLines,
  ];
}

function pickConversationCredential(extras: BootFileExtras): string {
  return extras.modelCredential === 'stored' ? 'stored:work-key' : 'deployment:scripted';
}
