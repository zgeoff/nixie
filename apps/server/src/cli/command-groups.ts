import type { CommandGroup } from './types';

// Each group loads on demand, through an import with a literal path so the bundler still includes
// it, and a command line loads only the group that holds its command.
export const commandGroups: readonly CommandGroup[] = [
  {
    names: ['serve'],
    load: async () => {
      const loaded = await import('./run-serve');

      return [['serve', loaded.runServe]];
    },
  },
  {
    names: ['check-encoder'],
    load: async () => {
      const loaded = await import('./check-encoder');

      return [['check-encoder', (flags, io) => loaded.checkEncoder(flags.encoder, io)]];
    },
  },
  {
    names: ['health', 'sandbox-manifest'],
    load: async () => {
      const loaded = await import('../deployment/create-deployment-commands');

      return loaded.createDeploymentCommands();
    },
  },
  {
    names: ['enrol-code', 'sessions', 'session-label'],
    load: async (host) => {
      const loaded = await import('./create-session-commands');

      return loaded.createSessionCommands(host);
    },
  },
  {
    names: ['passkey-code', 'passkeys'],
    load: async (host) => {
      const loaded = await import('./create-passkey-commands');

      return loaded.createPasskeyCommands(host);
    },
  },
  {
    names: [
      'task-pause',
      'task-resume',
      'task-stop',
      'task-restart',
      'task-close',
      'task-interrupt',
      'task-raise',
    ],
    takesTaskID: true,
    load: async (host) => {
      const loaded = await import('../task/create-task-commands');

      return loaded.createTaskCommands(host);
    },
  },
  {
    names: ['pause', 'resume', 'recovery'],
    load: async (host) => {
      const loaded = await import('../pause/create-pause-commands');

      return loaded.createPauseCommands(host);
    },
  },
  {
    names: ['spend raise'],
    load: async (host) => {
      const loaded = await import('../spend/create-spend-commands');

      return loaded.createSpendCommands(host);
    },
  },
  {
    names: ['budgets list', 'budgets ledger'],
    load: async (host) => {
      const loaded = await import('../budget/create-budget-commands');

      return loaded.createBudgetCommands(host);
    },
  },
  {
    names: ['reset'],
    load: async (host) => {
      const loaded = await import('./create-reset-commands');

      return loaded.createResetCommands(host);
    },
  },
  {
    names: [
      'memory-show',
      'memory-edit',
      'memory-retire',
      'memory-restore',
      'memory-forget',
      'memory-pin',
      'memory-unpin',
    ],
    load: async (host) => {
      const loaded = await import('./create-memory-commands');

      return loaded.createMemoryCommands(host);
    },
  },
  {
    names: ['memory-subjects'],
    load: async (host) => {
      const loaded = await import('./create-subject-commands');

      return loaded.createSubjectCommands(host);
    },
  },
  {
    names: ['skill-pending', 'skill-approve', 'skill-reject', 'skill-written', 'skill-resolve'],
    load: async (host) => {
      const loaded = await import('./create-skill-commands');

      return loaded.createSkillCommands(host);
    },
  },
  {
    names: ['prompt-pending', 'prompt-approve', 'prompt-reject'],
    load: async (host) => {
      const loaded = await import('../prompt/create-prompt-commands');

      return loaded.createPromptCommands(host);
    },
  },
  {
    names: [
      'rules list',
      'rules conflicts',
      'rules resolve',
      'proposals list',
      'proposals approve',
      'proposals reject',
    ],
    load: async (host) => {
      const loaded = await import('./create-rule-commands');

      return loaded.createRuleCommands(host);
    },
  },
  {
    names: ['definitions resolve'],
    load: async (host) => {
      const loaded = await import('./create-definition-commands');

      return loaded.createDefinitionCommands(host);
    },
  },
  {
    names: ['mandates list', 'mandates end'],
    load: async (host) => {
      const loaded = await import('./create-mandate-commands');

      return loaded.createMandateCommands(host);
    },
  },
  {
    names: ['mcp allow', 'mcp notices'],
    load: async (host) => {
      const loaded = await import('./create-mcp-commands');

      return loaded.createMcpCommands(host);
    },
  },
  {
    names: ['places list', 'places mark-known', 'places unmark'],
    load: async (host) => {
      const loaded = await import('./create-place-commands');

      return loaded.createPlaceCommands(host);
    },
  },
  {
    names: ['turn-input on', 'turn-input off', 'turn-input list', 'turn-input open'],
    load: async (host) => {
      const loaded = await import('../turn/create-turn-input-commands');

      return loaded.createTurnInputCommands(host);
    },
  },
  {
    names: ['backup', 'restore'],
    load: async () => {
      const loaded = await import('./build-backup-commands');

      return loaded.buildBackupCommands();
    },
  },
  {
    names: ['stage-backup'],
    load: async (host) => {
      const loaded = await import('../backup/create-stage-backup-commands');

      return loaded.createStageBackupCommands(host);
    },
  },
  {
    names: ['export'],
    load: async (host) => {
      const loaded = await import('./create-export-commands');

      return loaded.createExportCommands(host);
    },
  },
];
