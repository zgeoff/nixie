import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { hashTools } from './hash-tools';

test('it gives one hash for 2 tool lists that differ only in which tools are deferred', () => {
  const deferred = hashTools([
    {
      name: 'mcp__nixie__beds_water',
      description: 'Waters one bed.',
      inputSchema: { type: 'object' },
      isDeferred: true,
    },
    { name: 'mcp__nixie__tool_search', description: 'Finds a tool.', inputSchema: {} },
  ]);

  const loaded = hashTools([
    {
      name: 'mcp__nixie__beds_water',
      description: 'Waters one bed.',
      inputSchema: { type: 'object' },
    },
    { name: 'mcp__nixie__tool_search', description: 'Finds a tool.', inputSchema: {} },
  ]);

  expect(deferred).toBe(loaded);
});

test('it gives another hash for 2 tool lists that differ in a description', () => {
  const first = hashTools([
    { name: 'mcp__nixie__beds_water', description: 'Waters one bed.', inputSchema: {} },
  ]);

  const second = hashTools([
    { name: 'mcp__nixie__beds_water', description: 'Waters every bed.', inputSchema: {} },
  ]);

  expect(first).not.toBe(second);
});

test('it gives the SHA-256 of the sorted JSON of a list that defers no tool', () => {
  const hash = hashTools([
    { name: 'mcp__nixie__beds_water', description: 'Waters one bed.', inputSchema: {} },
  ]);

  expect(hash).toBe(
    createHash('sha256')
      .update(
        '[{"description":"Waters one bed.","inputSchema":{},"name":"mcp__nixie__beds_water"}]',
      )
      .digest('hex'),
  );
});
