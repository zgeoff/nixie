import { afterEach } from 'bun:test';
import { definitionSections } from '../section/definition-sections';
import { moduleSkills } from '../skill/module-skills';

afterEach(() => {
  definitionSections.set([]);
  definitionSections.setKeptFolders([]);
  moduleSkills.set([]);
});
