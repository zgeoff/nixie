import type { ConversionContext } from '../types.ts';

// A conversion into a v2 with notebook, mail, reminder and memory operations that declare no
// effects of their own, one imported task, and v1's coarse effects for the same tools.
export function buildMockConversionContext(
  overrides: Partial<ConversionContext> = {},
): ConversionContext {
  return {
    taskIDs: new Map([['tidy-notes', 'task-tidy']]),
    effects: new Map([
      ['notebook.write', []],
      ['notebook.read', []],
      ['mail.send', []],
      ['mail.read', []],
      ['reminders.set', []],
    ]),
    v1ToolEffects: new Map([
      ['notebook.write', ['write']],
      ['notebook.read', ['read']],
      ['mail.send', ['send']],
      ['mail.read', ['read']],
    ]),
    arguments: new Map([
      ['notebook.write', new Set(['title', 'text'])],
      ['notebook.read', new Set(['note'])],
      ['mail.send', new Set(['to', 'subject', 'body'])],
      ['mail.read', new Set(['message'])],
      ['reminders.set', new Set(['name', 'at'])],
      ['memory.remember', new Set(['text', 'topic', 'subject', 'from'])],
      ['memory.edit', new Set(['item', 'version', 'text', 'topic', 'subject', 'from'])],
    ]),
    v1PartialEffects: new Map(),
    assistantID: 'assistant',
    hostID: 'host',
    nowMs: Date.UTC(2026, 11, 10),
    ...overrides,
  };
}
