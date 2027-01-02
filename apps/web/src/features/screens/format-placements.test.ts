import { expect, test } from 'bun:test';
import { formatPlacements } from './format-placements.ts';

test.each([
  { title: 'no place', placements: [], words: 'Not displayed' },
  {
    title: 'two screens',
    placements: [
      { screenID: 'scn_hall', region: 'main', layout: null },
      { screenID: 'scn_desk', region: 'side', layout: null },
    ],
    words: 'On Hall tablet (main) and Desk (side)',
  },
  {
    title: 'a saved layout alone',
    placements: [{ screenID: 'scn_hall', region: 'main', layout: 'Morning' }],
    words: 'Not displayed. In the saved layout Morning of Hall tablet (main)',
  },
  {
    title: 'a screen and two saved layouts',
    placements: [
      { screenID: 'scn_hall', region: 'main', layout: null },
      { screenID: 'scn_hall', region: 'main', layout: 'Morning' },
      { screenID: 'scn_desk', region: 'side', layout: 'Evening' },
    ],
    words:
      'On Hall tablet (main). In the saved layouts Morning of Hall tablet (main) and Evening of Desk (side)',
  },
])('it says where an instance is for $title', (row) => {
  const screens = [
    { screenID: 'scn_hall', name: 'Hall tablet' },
    { screenID: 'scn_desk', name: 'Desk' },
  ];

  expect(formatPlacements(row.placements, screens)).toBe(row.words);
});
