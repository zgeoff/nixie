import { makeConditionCompiler } from './make-condition-compiler';
import type { CompiledCondition, ConditionSource } from './types';

const cacheLimit = 1000;

const cache = new Map<string, CompiledCondition>();

const compile = makeConditionCompiler('task', 'definition');

// nixie checks each condition text once, and reuses the result. The key holds the text with
// whether the rule has a note, because the note is the first step of the check.
export function readCompiledCondition(source: ConditionSource): CompiledCondition {
  const key = `${source.note === undefined ? '-' : 'n'}${source.cel}`;
  const cached = cache.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const compiled = compile(source.cel, source.note !== undefined);

  if (cache.size >= cacheLimit) {
    cache.clear();
  }

  cache.set(key, compiled);

  return compiled;
}
