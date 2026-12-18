import { useKey } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { Attachable, FilesPorts } from './attach-key.ts';
import { FILES_SERVICE } from './constants.ts';
import type { Files } from './types.ts';

interface Installed {
  readonly feature: string;
}

interface FileStoreUse extends Attachable {
  readonly service: typeof FILES_SERVICE;
  readonly [useKey]: { readonly bind: (binding: Installed) => () => void };
}

// The files a feature keeps and opens. List the result in the feature's uses.
export function fileStore(): Files & FileStoreUse {
  const installed: { feature: string | null; ports: FilesPorts | null } = {
    feature: null,
    ports: null,
  };

  const read = () => {
    if (installed.feature === null || installed.ports === null) {
      throw new Error(
        "this file store is not installed: list it in the feature's uses, and turn on files() in the plan",
      );
    }

    return { feature: installed.feature, ports: installed.ports };
  };

  return {
    service: FILES_SERVICE,
    stage: (file, asker) => read().ports.stage(file, asker),
    keep: (wired, staged, options) => {
      const use = read();

      return use.ports.keep(wired, use.feature, staged, options);
    },
    keepUpload: (tx, fileID, options) => {
      const use = read();

      return use.ports.keepUpload(tx, use.feature, fileID, options);
    },
    readInfo: (tx, fileID) => read().ports.readInfo(tx, fileID),
    readBytes: (context, fileID) => read().ports.readBytes(context, fileID),
    readIssues: (tx, schema, input) => read().ports.readIssues(tx, schema, input),
    [useKey]: {
      bind: (binding) => {
        installed.feature = binding.feature;

        return () => {
          installed.feature = null;
        };
      },
    },
    [attachKey]: (ports) => {
      installed.ports = ports;

      return () => {
        installed.ports = null;
      };
    },
  };
}
