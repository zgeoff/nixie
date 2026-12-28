import { isRecord } from './is-record.ts';

export type Prices = ReturnType<typeof parseConfig>['prices'];

export function parseConfig(text: string) {
  const config = parseFields(Bun.YAML.parse(text));
  const routes = parseFields(config['routes']);
  const route = parseFields(routes['preview']);
  const provider = parseFields(parseFields(config['providers'])['anthropic']);
  const limits = parseFields(provider['limits']);
  const listen = parseFields(config['listen']);
  const prices = parseFields(route['prices']);
  const long = parseFields(prices['long_prompt']);

  if (
    listen['hostname'] !== '127.0.0.1' ||
    listen['port'] !== 8082 ||
    config['store'] !== '/data/count.json' ||
    parseFields(config['periods'])['zone'] !== 'UTC' ||
    Object.keys(routes).length !== 1 ||
    route['provider'] !== 'anthropic' ||
    route['model'] !== 'claude-haiku-5-5' ||
    route['upstream'] !== 'https://api.anthropic.com'
  ) {
    throw new Error('Unexpected preview gateway configuration');
  }

  return {
    model: route['model'],
    upstream: route['upstream'],
    limits: { day: parseAmount(limits['day']), month: parseAmount(limits['month']) },
    listen: { hostname: listen['hostname'], port: listen['port'] },
    store: config['store'],
    prices: {
      ...parseRates(prices),
      long_prompt: { ...parseRates(long), over_tokens: parseAmount(long['over_tokens']) },
    },
  };
}

function parseFields(value: unknown) {
  if (!isRecord(value)) {
    throw new Error('Missing gateway settings');
  }

  return value;
}

function parseAmount(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error('Expected a positive gateway price or limit');
  }

  return value;
}

function parseRates(fields: Readonly<Record<string, unknown>>) {
  return {
    input: parseAmount(fields['input']),
    cached_input: parseAmount(fields['cached_input']),
    cache_write: parseAmount(fields['cache_write']),
    cache_write_1h: parseAmount(fields['cache_write_1h']),
    output: parseAmount(fields['output']),
  };
}
