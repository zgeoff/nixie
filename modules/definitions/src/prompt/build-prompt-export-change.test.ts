import { expect, test } from 'bun:test';
import { buildPromptExportChange } from './build-prompt-export-change';

test('it builds the same change from the same approval', () => {
  const input = {
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction' as const,
    entry: { instruction: 'prompts/compaction-instruction.md' },
    files: [{ path: 'prompts/compaction-instruction.md', text: 'Write in short sentences.\n' }],
    reason: 'Shorter memories.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\n',
  };

  expect(buildPromptExportChange(input)).toStrictEqual(buildPromptExportChange(input));
});

test('it builds a change with no safety note when the override keeps the built-in safety part', () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { instruction: 'prompts/compaction-instruction.md' },
    files: [{ path: 'prompts/compaction-instruction.md', text: 'Write in short sentences.\n' }],
    reason: 'Shorter memories.\nOne idea per item.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\n',
  });

  expect(change).toStrictEqual({
    branch: 'nixie/prompt/compaction',
    title: 'Override the compaction prompt with the version nixie proposed',
    message: 'Override the compaction prompt with the version nixie proposed',
    body: 'nixie proposed this override of the `compaction` prompt, and the owner approved it: approval `approval-a`, proposal `k3x9m2p7qa`.\n\nThe reason the proposal gives:\n\n> Shorter memories.\n> One idea per item.\n\nThe override applies after this pull request merges and `live` is promoted.\n',
    files: new Map([
      ['prompts/compaction-instruction.md', 'Write in short sentences.\n'],
      [
        'nixie.yaml',
        'format: 3\nprompts:\n  compaction:\n    instruction: "prompts/compaction-instruction.md"\n',
      ],
    ]),
  });
});

test("it moves a part file that another prompt reads to the prompt's own folder, and leaves that prompt's file", () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { instruction: 'prompts/shared.md' },
    files: [{ path: 'prompts/shared.md', text: 'Keep it to {{ summary.words }} words.\n' }],
    reason: 'Shorter summaries.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\nprompts:\n  task:\n    instructions: prompts/shared.md\n',
  });

  expect(change.files).toStrictEqual(
    new Map([
      ['prompts/compaction/shared.md', 'Keep it to {{ summary.words }} words.\n'],
      [
        'nixie.yaml',
        'format: 3\nprompts:\n  task:\n    instructions: prompts/shared.md\n  compaction:\n    instruction: "prompts/compaction/shared.md"\n',
      ],
    ]),
  );

  expect(change.body).toInclude(
    'The proposal names `prompts/shared.md`, which the `task` prompt reads too, so the change writes the part to `prompts/compaction/shared.md`.',
  );
});

test('it removes a part file that only the replaced entry read, and notes it', () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { _template: 'Summarize in {{ summary.words }} words.' },
    files: [],
    reason: 'One line is enough.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\nprompts:\n  compaction:\n    instruction: prompts/old.json\n',
  });

  expect(change.files).toStrictEqual(
    new Map([
      ['prompts/old.json', null],
      [
        'nixie.yaml',
        'format: 3\nprompts:\n  compaction:\n    _template: "Summarize in {{ summary.words }} words."\n',
      ],
    ]),
  );

  expect(change.body).toInclude(
    'The `compaction` entry it replaces read `prompts/old.json`, and no prompt reads it after the change, so the change removes it.',
  );
});

test('it removes a part file that the replaced entry read when the new template text names its path', () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { _template: 'prompts/old.json' },
    files: [],
    reason: 'One line is enough.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\nprompts:\n  compaction:\n    instruction: prompts/old.json\n',
  });

  expect(change.files).toStrictEqual(
    new Map([
      ['prompts/old.json', null],
      ['nixie.yaml', 'format: 3\nprompts:\n  compaction:\n    _template: "prompts/old.json"\n'],
    ]),
  );
});

test('it keeps a file outside the prompts folder that the replaced entry read', () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { _template: 'Summarize in {{ summary.words }} words.' },
    files: [],
    reason: 'One line is enough.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\nprompts:\n  compaction:\n    instruction: persona.md\n',
  });

  expect(change.files).toStrictEqual(
    new Map([
      [
        'nixie.yaml',
        'format: 3\nprompts:\n  compaction:\n    _template: "Summarize in {{ summary.words }} words."\n',
      ],
    ]),
  );
});

test('it keeps a part file of the replaced entry that another prompt reads', () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { _template: 'Summarize in {{ summary.words }} words.' },
    files: [],
    reason: 'One line is enough.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest:
      'format: 3\nprompts:\n  task:\n    instructions: prompts/shared.md\n  compaction:\n    instruction: prompts/shared.md\n',
  });

  expect(change.files).toStrictEqual(
    new Map([
      [
        'nixie.yaml',
        'format: 3\nprompts:\n  task:\n    instructions: prompts/shared.md\n  compaction:\n    _template: "Summarize in {{ summary.words }} words."\n',
      ],
    ]),
  );
});

test("it refuses a part file that another prompt reads when that prompt also reads the path in the prompt's own folder", () => {
  expect(() =>
    buildPromptExportChange({
      approvalID: 'approval-a',
      proposalID: 'k3x9m2p7qa',
      promptID: 'compaction',
      entry: { instruction: 'prompts/shared.md' },
      files: [{ path: 'prompts/shared.md', text: 'Keep it short.\n' }],
      reason: 'Shorter summaries.',
      text: { agentName: null, ownerName: 'the owner' },
      sizes: new Map(),
      manifest:
        'format: 3\nprompts:\n  task:\n    instructions: prompts/shared.md\n    safety: prompts/compaction/shared.md\n',
    }),
  ).toThrowWithMessage(
    Error,
    'the compaction override writes prompts/shared.md, which another prompt reads, and the path it would move to, prompts/compaction/shared.md, is taken',
  );
});

test("it refuses a part file that another prompt reads when the proposal holds a file at the path in the prompt's own folder", () => {
  expect(() =>
    buildPromptExportChange({
      approvalID: 'approval-a',
      proposalID: 'k3x9m2p7qa',
      promptID: 'compaction',
      entry: { instruction: 'prompts/shared.md', safety: 'prompts/compaction/shared.md' },
      files: [
        { path: 'prompts/shared.md', text: 'Keep it short.\n' },
        { path: 'prompts/compaction/shared.md', text: 'Quote nothing.\n' },
      ],
      reason: 'Shorter summaries.',
      text: { agentName: null, ownerName: 'the owner' },
      sizes: new Map(),
      manifest: 'format: 3\nprompts:\n  task:\n    instructions: prompts/shared.md\n',
    }),
  ).toThrowWithMessage(
    Error,
    'the compaction override writes prompts/shared.md, which another prompt reads, and the path it would move to, prompts/compaction/shared.md, is taken',
  );
});

test('it refuses an override that takes nixie.yaml past the size limit of a definitions file', () => {
  expect(() =>
    buildPromptExportChange({
      approvalID: 'approval-a',
      proposalID: 'k3x9m2p7qa',
      promptID: 'compaction',
      entry: { _template: `{{ parts.safety }}${'a'.repeat(1024 * 1024 - 100)}` },
      files: [],
      reason: 'A longer template.',
      text: { agentName: null, ownerName: 'the owner' },
      sizes: new Map(),
      manifest: `format: 3\n# ${'b'.repeat(200)}\n`,
    }),
  ).toThrowWithMessage(
    Error,
    'the compaction override takes nixie.yaml past the 1048576-byte limit of a definitions file',
  );
});

test('it refuses an override that takes the definitions past the total size limit of the seed', () => {
  expect(() =>
    buildPromptExportChange({
      approvalID: 'approval-a',
      proposalID: 'k3x9m2p7qa',
      promptID: 'compaction',
      entry: { safety: 'prompts/compaction-safety.md' },
      files: [{ path: 'prompts/compaction-safety.md', text: 'a'.repeat(100_000) }],
      reason: 'A longer safety part.',
      text: { agentName: null, ownerName: 'the owner' },
      sizes: new Map([
        ['nixie.yaml', 10],
        ['prompts/bulk.md', 10_400_000],
      ]),
      manifest: 'format: 3\n',
    }),
  ).toThrowWithMessage(
    Error,
    'the compaction override takes the definitions to 10500076 bytes, past the 10485760-byte limit the seed keeps to',
  );
});

test('it leaves the bytes of a part file it removes out of the total size', () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { safety: 'prompts/compaction-safety.md' },
    files: [{ path: 'prompts/compaction-safety.md', text: 'a'.repeat(100_000) }],
    reason: 'A shorter safety part.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map([
      ['nixie.yaml', 60],
      ['prompts/old.md', 10_400_000],
    ]),
    manifest: 'format: 3\nprompts:\n  compaction:\n    safety: prompts/old.md\n',
  });

  expect(change.files.get('prompts/old.md')).toBeNull();
});

test("it notes a template that never reads the prompt's safety part", () => {
  const change = buildPromptExportChange({
    approvalID: 'approval-a',
    proposalID: 'k3x9m2p7qa',
    promptID: 'compaction',
    entry: { _template: '{{ parts.instruction }}' },
    files: [],
    reason: 'Drop the safety part.',
    text: { agentName: null, ownerName: 'the owner' },
    sizes: new Map(),
    manifest: 'format: 3\n',
  });

  expect(change.body).toEndWith(
    "The override's template never reads `{{ parts.safety }}`, so the `compaction` prompt runs without its built-in safety rules.\n",
  );
});

test('it refuses to overwrite a fixed path shared with another prompt', () => {
  expect(() =>
    buildPromptExportChange({
      approvalID: 'a',
      proposalID: 'p',
      promptID: 'compaction',
      reason: 'Shorter text.',
      text: { agentName: null, ownerName: 'Alex' },
      entry: { instruction: 'prompts/compaction/instruction.md' },
      files: [{ path: 'prompts/compaction/instruction.md', text: 'Write briefly.' }],
      manifest:
        'format: 3\nprompts:\n  task:\n    instructions: prompts/compaction/instruction.md\n',
      sizes: new Map(),
    }),
  ).toThrow('Another prompt reads prompts/compaction/instruction.md');
});

test('it removes the last file and leaves an empty mapping on reset', () => {
  const change = buildPromptExportChange({
    approvalID: 'a',
    proposalID: 'p',
    promptID: 'compaction',
    reason: 'Restore the default.',
    text: { agentName: null, ownerName: 'Alex' },
    entry: {},
    files: [],
    manifest: 'format: 3\nprompts:\n  compaction:\n    instruction: prompts/old.md\n',
    sizes: new Map(),
  });

  expect(change.files).toStrictEqual(
    new Map([
      ['prompts/old.md', null],
      ['nixie.yaml', 'format: 3\nprompts:\n  compaction: {}\n'],
    ]),
  );
});
