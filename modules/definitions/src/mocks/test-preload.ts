import { afterEach } from 'bun:test';
import { moduleSkills } from '../skill/module-skills';

afterEach(() => {
  moduleSkills.set([]);
});
