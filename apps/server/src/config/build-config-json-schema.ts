import invariant from 'tiny-invariant';
import { z } from 'zod';
import { deploymentConfigSchema } from '../deployment/deployment-config-schema';
import { imageProviderAPI } from '../part/image-provider-api';

interface ReleaseRule {
  readonly path: readonly string[];
  readonly keywords: (node: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}

// z.url checks the protocol of an http URL and that :// follows it, which format uri leaves out
const httpURLPattern = '^[Hh][Tt][Tt][Pp][Ss]?://';

// z.url refuses a port above 65535, and reads leading zeros as part of the number
const outOfRangePortPattern = String.raw`^[^:]*://(?:[^/\\]*@)?(?:\[[^\]/\\]*\]|[^/\\:@\[\]]*):0*(?:[1-9]\d{5,}|6553[6-9]|655[4-9]\d|65[6-9]\d{2}|6[6-9]\d{3}|[7-9]\d{4})`;

const loopProfilePath = [
  'properties',
  'models',
  'properties',
  'profiles',
  'additionalProperties',
  'oneOf',
  '2',
];

// z.toJSONSchema drops every rule that zod checks in code, such as a refinement, so these rules
// add each one back to the published schema.
const releaseRules: readonly ReleaseRule[] = [
  { path: ['properties', 'sandbox', 'properties', 'adapter'], keywords: () => ({ enum: ['imp'] }) },
  { path: [], keywords: (node) => ({ required: [...toStrings(node['required']), 'imp'] }) },
  {
    path: [
      'properties',
      'images',
      'anyOf',
      '0',
      'properties',
      'profiles',
      'additionalProperties',
      'properties',
      'provider',
    ],
    keywords: () => ({ enum: Object.keys(imageProviderAPI) }),
  },

  // With a gateway, the gateway prices each reply, so a profile beside the spendStop section sets
  // no prices. The anyOf reads: no spendStop section, or no profile with prices.
  {
    path: [],
    keywords: () => ({
      anyOf: [
        { not: { type: 'object', properties: { spendStop: {} }, required: ['spendStop'] } },
        {
          type: 'object',
          properties: {
            models: {
              type: 'object',
              properties: {
                profiles: {
                  type: 'object',
                  additionalProperties: {
                    type: 'object',
                    not: { type: 'object', properties: { prices: {} }, required: ['prices'] },
                  },
                },
              },
            },
          },
        },
      ],
    }),
  },

  // The server reaches a ChatGPT plan login's gateway through the spendStop section. The allOf
  // reads: a spendStop section, or no loop profile with a plan login on openai-responses.
  {
    path: [],
    keywords: () => ({
      allOf: [
        {
          anyOf: [
            { type: 'object', properties: { spendStop: {} }, required: ['spendStop'] },
            {
              type: 'object',
              properties: {
                models: {
                  type: 'object',
                  properties: {
                    profiles: {
                      type: 'object',
                      additionalProperties: {
                        not: {
                          type: 'object',
                          properties: {
                            harness: { const: 'loop' },
                            plan_login: { const: true },
                            api: { const: 'openai-responses' },
                          },
                          required: ['harness', 'plan_login', 'api'],
                        },
                      },
                    },
                  },
                },
              },
            },
          ],
        },
      ],
    }),
  },
  {
    path: ['properties', 'models', 'properties', 'roles'],
    keywords: () => ({ required: ['conversation'] }),
  },
  {
    path: [
      'properties',
      'models',
      'properties',
      'profiles',
      'additionalProperties',
      'oneOf',
      '0',
      'properties',
      'base_url',
    ],
    keywords: () => ({ pattern: httpURLPattern }),
  },

  // A loop profile's base_url takes an origin and a path only, with no * that the broker reads as a
  // wildcard, and a ChatGPT plan login on openai-responses sends to chatgpt.com. An empty user name
  // and password pass at runtime, and a backslash ends the host as / does.
  {
    path: [...loopProfilePath, 'properties', 'base_url'],
    keywords: () => ({
      pattern: httpURLPattern,
      not: {
        anyOf: [
          { pattern: '[?#*]' },
          { pattern: String.raw`^[^:]*://[^/\\@]*[^/\\@:][^/\\@]*@` },
          { pattern: outOfRangePortPattern },
        ],
      },
    }),
  },
  {
    path: loopProfilePath,
    keywords: () => ({
      anyOf: [
        {
          not: {
            properties: { plan_login: { const: true }, api: { const: 'openai-responses' } },
            required: ['plan_login', 'api'],
          },
        },
        { properties: { base_url: { enum: ['https://chatgpt.com', 'https://chatgpt.com/'] } } },
      ],
    }),
  },
  {
    path: [
      'properties',
      'turn_input_log',
      'properties',
      'sources',
      'additionalProperties',
      'properties',
      'base_url',
    ],
    keywords: () => ({ pattern: httpURLPattern }),
  },

  // A release build serves no host in memory, so its mail section names Fastmail and the credential
  // that Fastmail needs.
  {
    path: ['properties', 'mail'],
    keywords: (node) => ({ required: [...toStrings(node['required']), 'host', 'credential'] }),
  },
  { path: ['properties', 'mail', 'properties', 'host'], keywords: () => ({ enum: ['fastmail'] }) },
  {
    path: ['properties', 'imp', 'properties', 'url'],
    keywords: () => ({ pattern: httpURLPattern }),
  },

  // Intl also resolves aliases, offsets and any letter case beside these canonical names, so the
  // schema can refuse a zone that nixie reads but never the reverse.
  {
    path: ['properties', 'time', 'properties', 'default_zone'],
    keywords: () => ({ enum: Intl.supportedValuesOf('timeZone') }),
  },
];

export function buildConfigJSONSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(deploymentConfigSchema, { io: 'input', target: 'draft-2020-12' });

  for (const rule of releaseRules) {
    const node = getSchemaNode(schema, rule.path);

    Object.assign(node, rule.keywords(node));
  }

  return {
    ...schema,
    title: 'nixie deployment configuration',
    description:
      'The config.yaml that nixie reads once at start, /etc/nixie/config.yaml by default',
  };
}

function toStrings(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function getSchemaNode(schema: unknown, path: readonly string[]): Record<string, unknown> {
  let node = schema;

  for (const key of path) {
    invariant(
      isSchemaNode(node) || Array.isArray(node),
      `the config schema has no node at ${path.join('.')}`,
    );

    node = Array.isArray(node) ? node[Number(key)] : node[key];
  }

  invariant(isSchemaNode(node), `the config schema has no node at ${path.join('.')}`);

  return node;
}

function isSchemaNode(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
