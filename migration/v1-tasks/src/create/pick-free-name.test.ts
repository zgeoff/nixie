import { expect, test } from 'bun:test';
import { pickFreeName } from './pick-free-name';

test.each([
  {
    title: 'a free name',
    name: ' Slate prices ',
    taken: [],
    planned: [],
    expected: 'Slate prices',
  },
  {
    title: 'a name on two lines',
    name: 'Slate\r\nprices',
    taken: [],
    planned: [],
    expected: 'Slate prices',
  },
  {
    title: 'a taken name',
    name: 'Slate prices',
    taken: ['Slate prices'],
    planned: ['Slate prices'],
    expected: 'Slate prices 2',
  },
  {
    title: 'a name taken twice',
    name: 'Slate prices',
    taken: ['Slate prices', 'Slate prices 2'],
    planned: ['Slate prices'],
    expected: 'Slate prices 3',
  },
  {
    title: 'a number that another definition has in its own name',
    name: 'Slate prices',
    taken: ['Slate prices'],
    planned: ['Slate prices', 'Slate prices 2'],
    expected: 'Slate prices 3',
  },
  {
    title: 'a taken name as long as a name can be',
    name: 'n'.repeat(120),
    taken: ['n'.repeat(120)],
    planned: [],
    expected: `${'n'.repeat(118)} 2`,
  },
  {
    title: 'a long name with a wide character where it is cut',
    name: `${'n'.repeat(117)}🌊n`,
    taken: [`${'n'.repeat(117)}🌊n`],
    planned: [],
    expected: `${'n'.repeat(117)} 2`,
  },
])('it picks a name for $title', (row) => {
  const picked = pickFreeName(row.name, new Set(row.taken), new Set(row.planned));

  expect(picked).toBe(row.expected);
});
