import { expect, test } from 'bun:test';
import { pickGivenSettings } from './pick-given-settings';

test.each([
  {
    title: 'nothing',
    model: null,
    skills: [],
    expected: { model: null, skills: [], dropped: [] },
  },
  {
    title: 'a model and skills that nixie holds',
    model: 'heron',
    skills: ['tides', 'devices:widgets'],
    expected: { model: 'heron', skills: ['tides', 'screens:widgets'], dropped: [] },
  },
  {
    title: 'a skill that nixie lacks beside one it holds',
    model: null,
    skills: ['knots', 'tides'],
    expected: {
      model: null,
      skills: ['tides'],
      dropped: ["the skill knots, which v2 doesn't have"],
    },
  },
  {
    title: 'only a model and skills that nixie lacks',
    model: 'egret',
    skills: ['knots', 'charts'],
    expected: {
      model: null,
      skills: [],
      dropped: [
        'the model egret, so it runs on the usual one until you pick another on its page',
        "the skills knots, charts, which v2 doesn't have",
      ],
    },
  },
])('it gives a task what nixie holds of $title', (row) => {
  const given = pickGivenSettings(
    { model: row.model, skills: row.skills, accountPins: [] },
    {
      models: new Set(['heron']),
      skills: new Set(['tides', 'screens:widgets']),
      accountIDs: new Set(),
    },
  );

  expect(given).toStrictEqual({ ...row.expected, accounts: null, lostHolds: [] });
});
