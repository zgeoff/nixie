import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildTarballURL } from '../package/build-tarball-url';
import { toPackageCardBytes } from '../package/package-card';
import type { DeviceToolOptions } from './device-tool-options';
import { readAddPackageCall } from './read-add-package-call';
import { refuseDevice } from './refuse-device';
import { runPackageInstall } from './run-package-install';

const packageOutput = z.strictObject({
  package: z.string().exactOptional(),
  files: z.array(z.string()).exactOptional(),
  fileCount: wholeNumber().exactOptional(),
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
});

export function buildDeviceAddPackageTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.add_package',
    description:
      'Installs one npm package at an exact version, so a page in a device region can load it, ' +
      'and returns the list of its files. Use it when a page needs a library, such as a chart ' +
      'library. Then name it as name@version in the packages of device.region. It refuses a ' +
      'range or a tag in place of the version, a tarball whose hash differs from the one the ' +
      "registry lists, and a package over 5 MiB once unpacked. Unless one of {{ owner.name }}'s " +
      'rules allows the install, it waits for {{ owner.name }} to approve it.',
    input: z.strictObject({
      name: z.string().min(1).describe('The npm package name, such as chart.js or @scope/name.'),
      version: z
        .string()
        .min(1)
        .describe('An exact version, such as 4.4.6, with no range and no tag.'),
    }),
    output: packageOutput,
    declaration: {
      effects: ['install_package'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        package: 'owner_data',
        files: 'untrusted',
        fileCount: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'queued',
    prepare: async (input) => {
      const found = await readAddPackageCall(options, input);

      if (found.status === 'invalid') {
        return refuseDevice('INVALID', found.message);
      }

      if (found.status === 'refused') {
        return found.result;
      }

      const metadata = found.metadata;
      const tarballURL = buildTarballURL(found.fetching.registry, metadata.name, metadata.version);

      return {
        destinations: [new URL(found.fetching.registry).host],
        expectURL: `${tarballURL}#${metadata.integrity}`,
        attachments: [toPackageCardBytes(metadata)],
        isKeptWhenAllowed: true,
      };
    },
    run: (call, context) =>
      runPackageInstall(options, call.input, {
        callSequence: context.callSequence,
        thread: context.run.thread,
      }),
  });
}
