import { expect, onTestFinished, test } from 'bun:test';
import { definitionSections } from '@heynixie/definitions';
import { fillDefinitionSections } from './fill-definition-sections';

function setupTest() {
  onTestFinished(() => {
    definitionSections.set([]);
    definitionSections.setKeptFolders([]);
  });
}

test('it adds the voice folder to the sections of the definitions when the voice section is there', () => {
  setupTest();
  fillDefinitionSections({ voice: {} });

  expect(definitionSections.list().map((section) => section.folder)).toStrictEqual(['voice']);
});

test('it adds the mcp folder to the sections of the definitions when the mcp section is there', () => {
  setupTest();
  fillDefinitionSections({ mcp: {} });

  expect(definitionSections.list().map((section) => section.folder)).toStrictEqual(['mcp']);
});

test('it adds both folders when both sections are there', () => {
  setupTest();
  fillDefinitionSections({ voice: {}, mcp: {} });

  expect(definitionSections.list().map((section) => section.folder)).toStrictEqual([
    'voice',
    'mcp',
  ]);
});

test('it leaves the definitions with no feature folder when no section is there', () => {
  setupTest();
  fillDefinitionSections({ voice: {}, mcp: {} });
  fillDefinitionSections({});

  expect(definitionSections.list()).toStrictEqual([]);
});

test('it keeps the mcp folder a definitions folder when no mcp section is there', () => {
  setupTest();
  fillDefinitionSections({});

  expect(definitionSections.listKeptFolders()).toStrictEqual(['mcp']);
});
