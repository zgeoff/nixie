import { expect, onTestFinished, test } from 'bun:test';
import { addedProposalKinds } from '@heynixie/proposals';
import { fillProposalKinds } from './fill-proposal-kinds';

function setupTest() {
  onTestFinished(() => {
    addedProposalKinds.set([]);
  });
}

test('it adds the mcp family to the kinds of proposal when the mcp section is there', () => {
  setupTest();
  fillProposalKinds({ mcp: {} });

  expect(addedProposalKinds.list().map((kind) => kind.family)).toStrictEqual(['mcp']);
});

test('it names the mcp family for the notes of the inbox when the mcp section is there', () => {
  setupTest();
  fillProposalKinds({ mcp: {} });

  expect(addedProposalKinds.findLabel('mcp')).toBe('MCP change');
});

test('it leaves out the mcp family when the mcp section is absent', () => {
  setupTest();
  fillProposalKinds({ mcp: {} });
  fillProposalKinds({});

  expect(addedProposalKinds.list()).toStrictEqual([]);
});
