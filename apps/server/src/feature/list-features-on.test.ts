import { expect, test } from 'bun:test';
import type { FeatureID } from '@heynixie/contract';
import type { FeatureConfig } from './list-features-on';
import { listFeaturesOn } from './list-features-on';

test.each<{ feature: FeatureID; config: FeatureConfig; on: FeatureID[] }>([
  {
    feature: 'reminders',
    config: { images: null, reminders: {} },
    on: ['reminders'],
  },
  {
    feature: 'computer',
    config: { reminders: null, images: null, computer: {} },
    on: ['computer'],
  },
  {
    feature: 'code',
    config: { reminders: null, images: null, code: {} },
    on: ['code'],
  },
  {
    feature: 'devices',
    config: { reminders: null, images: null, devices: {} },
    on: ['devices'],
  },
  {
    feature: 'google',
    config: { reminders: null, images: null, google: {} },
    on: ['google'],
  },
  {
    feature: 'mcp',
    config: { reminders: null, images: null, mcp: {} },
    on: ['mcp'],
  },
  {
    feature: 'voice',
    config: { reminders: null, images: null, voice: {} },
    on: ['voice'],
  },
  {
    feature: 'coding',
    config: { reminders: null, images: null, coding: {} },
    on: ['coding'],
  },
  {
    feature: 'search',
    config: { reminders: null, images: null, search: {} },
    on: ['search'],
  },
  {
    feature: 'listen',
    config: { reminders: null, images: null, listen: {} },
    on: ['listen'],
  },
  {
    feature: 'images',
    config: { reminders: null, images: {} },
    on: ['images'],
  },
  {
    feature: 'mail',
    config: { reminders: null, images: null, mail: {} },
    on: ['mail'],
  },
  {
    feature: 'phone',
    config: { reminders: null, images: null, phone: {} },
    on: ['phone'],
  },
  {
    feature: 'spend',
    config: { reminders: null, images: null, spendStop: {} },
    on: ['spend'],
  },
])('it turns $feature on by its rule, and no other feature', (row) => {
  expect(listFeaturesOn(row.config)).toStrictEqual(row.on);
});

test('it leaves google off when the config has no google section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('google');
});

test('it leaves devices off when the config has no devices section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('devices');
});

test('it leaves voice off when the config has no voice section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('voice');
});

test('it leaves search off when the config has no search section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('search');
});

test('it leaves images off when the config sets no images section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('images');
});

test('it leaves mcp off when the config has no mcp section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('mcp');
});

test('it leaves coding off when the config has no coding section', () => {
  const features = listFeaturesOn({ reminders: null, images: null });

  expect(features).not.toContain('coding');
});
