import { expect, test } from 'bun:test';
import { parseTestModel } from './parse-test-model.ts';

test.each(['https://models.example.test', 'http://user@localhost:5432'])(
  'it rejects a model URL that is outside loopback or carries a credential: %s',
  (baseURL) => {
    const text = JSON.stringify({
      baseURL,
      model: 'scripted',
      effort: 'medium',
      contextWindow: 500,
    });

    expect(() => parseTestModel(text)).toThrow('use a loopback URL');
  },
);
