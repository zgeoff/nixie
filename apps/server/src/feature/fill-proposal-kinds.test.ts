import { expect, onTestFinished, test } from 'bun:test';
import { addedProposalKinds } from '@heynixie/proposals';
import { fillProposalKinds } from './fill-proposal-kinds';

function setupTest() {
  onTestFinished(() => {
    addedProposalKinds.set([]);
  });
}

test('it adds the mcp family to the kinds of proposal', () => {
  setupTest();
  fillProposalKinds();

  expect(addedProposalKinds.list().map((kind) => kind.family)).toStrictEqual(['mcp']);
});

test('it names the mcp family for the notes of the inbox', () => {
  setupTest();
  fillProposalKinds();

  expect(addedProposalKinds.findLabel('mcp')).toBe('MCP change');
});
