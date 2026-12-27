import { serviceUseMark } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { Attachable, FilesPorts } from './attach-key.ts';
import { FILES_SERVICE } from './constants.ts';
import type { Files } from './types.ts';

// The feature the host binds the use to.
interface FilesBinding {
  readonly feature: string;
}

export interface FilesUse extends Attachable {
  readonly service: typeof FILES_SERVICE;
  readonly [serviceUseMark]: { readonly bind: (binding: FilesBinding) => () => void };
}

// The files a feature stages, saves and opens. List the result in the feature's uses.
export function createFilesUse(): Files & FilesUse {
  const installed: { feature: string | null; ports: FilesPorts | null } = {
    feature: null,
    ports: null,
  };

  const readInstalled = () => {
    if (installed.feature === null || installed.ports === null) {
      throw new Error(
        "this files use is not installed: list it in the feature's uses, and turn on files.create() in the plan",
      );
    }

    return { feature: installed.feature, ports: installed.ports };
  };

  const writeSavedFile: Files['save'] = (wired, staged, options) => {
    const use = readInstalled();

    return use.ports.save(wired, use.feature, staged, options);
  };

  return {
    service: FILES_SERVICE,
    stage: (file, asker) => readInstalled().ports.stage(file, asker),
    forgetOwn: (wired, fileID) => {
      const use = readInstalled();

      return use.ports.forgetOwn(wired, use.feature, fileID);
    },
    save: writeSavedFile,
    readInfo: (from, fileID) => readInstalled().ports.readInfo(from, fileID),
    readBytes: (context, fileID) => readInstalled().ports.readBytes(context, fileID),
    readOwn: (context, fileID) => {
      const use = readInstalled();

      return use.ports.readOwn(context, use.feature, fileID);
    },
    readMadeWith: (wired, fileID) => readInstalled().ports.readMadeWith(wired, fileID),
    [serviceUseMark]: {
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
