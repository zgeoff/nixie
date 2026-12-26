import { PlaceRefusedError, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { parsePackageSpec } from './parse-package-spec.ts';
import { readPackages } from './read-packages.ts';
import { runPackageDownload } from './run-package-download.ts';
import { addedPackage, writePackage } from './write-package.ts';
import type { SentPackage } from './write-package.ts';

const input = z.strictObject({
  name: z.string().min(1).max(214).describe('Its npm name, such as chart.js or @scope/name.'),
  version: z
    .string()
    .min(1)
    .max(100)
    .describe('One exact version, such as 4.4.6. No range or tag.'),
});

const intent = z.object({ name: z.string(), version: z.string() });

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.notExact,
  refusals.noRenderer,
  refusals.alreadyAdded,
  refusals.missing,
  refusals.tooBig,
  refusals.badPackage,
  refusals.registryUnavailable,
]);

export function buildAddPackage(kit: ScreensKit, parts: ScreensParts) {
  const registry = parts.options.packageRegistry;

  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const spec = parsePackageSpec(`${given.name}@${given.version}`);

    if (spec === null) {
      return refuse({ kind: 'not-exact' });
    }

    if (parts.drawing === null) {
      return refuse({ kind: 'no-renderer' });
    }

    const text = `${spec.name}@${spec.version}`;

    const held = await readPackages(tx, [text]);

    return held.has(text)
      ? refuse({ kind: 'already-added' })
      : ({ kind: 'ready', spec, text, drawing: parts.drawing } as const);
  };

  return kit.operation({
    description:
      'Adds one npm package at an exact version, for the pages of widgets to load, and returns the paths of its files. Use it when a page needs a library, such as one for charts. Then name it in the packages of the manifest, such as chart.js@4.4.6, and load a file of it as packages/chart.js@4.4.6/dist/chart.umd.js. nixie checks the hash that the registry lists. It takes no package over 5 MiB unpacked.',
    input,
    isOffered: () => parts.drawing !== null,
    output: addedPackage,
    refusal: refusalSchema,
    describeRefusal: (refusal) =>
      refusal.kind === 'missing'
        ? 'The registry has no such package, or no such version of it. Check the name and the version.'
        : describeScreensRefusal(refusal),
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: () => ({
      ...CHANGE_IMPACT,
      contacts: [new URL(registry).origin],
      uses: [],
      price: 0,
    }),
    describe: (given) => ({
      sentence: `Add the package ${given.name}`,
      fields: [
        { label: 'Version', value: given.version },
        { label: 'From', value: registry },
        { label: 'Runs', value: "only inside a widget's frame, with no access to nixie" },
      ],
      approveLabel: 'Add',
    }),
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : tx.send(step.spec);
    },
    send: {
      intent,
      retry: { kind: 'repeatable' },
      waitMs: 120_000,
      attempt: async (spec, context): Promise<SentPackage> => {
        const drawing = parts.drawing;

        if (drawing === null) {
          return { kind: 'registry-unavailable' };
        }

        try {
          const download = await runPackageDownload({ drawing, registry }, context, spec);

          if (download.kind !== 'downloaded') {
            return download;
          }

          const { bundle, ...facts } = download;

          const file = await parts.files.stage(
            {
              name: `${spec.name}@${spec.version}`,
              mediaType: 'application/octet-stream',
              bytes: bundle,
            },
            context,
          );

          return { ...facts, paths: [...facts.paths], staged: file.staged };
        } catch (error) {
          // The rules may change, and a stop of nixie runs the attempt again.
          if (error instanceof PlaceRefusedError || context.signal.aborted) {
            throw error;
          }

          return { kind: 'registry-unavailable' };
        }
      },

      // Without an answer, the send itself says what became of it.
      record: (tx, spec, outcome) =>
        outcome.kind === 'done' && outcome.sent !== null
          ? writePackage(tx, parts, spec, outcome.sent)
          : Promise.resolve(),
    },
  });
}
