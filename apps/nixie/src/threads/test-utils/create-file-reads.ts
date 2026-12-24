import type { ThreadFiles } from '@heynixie/files';

type AgentFiles = Pick<ThreadFiles, 'readInfo' | 'readPicture'>;

export interface FileReads {
  // Whether each read of a file for words fails, and how many did.
  isBroken: boolean;
  failed: number;

  // Runs before a read of a file for words ends, in the transaction of the read.
  reading?: () => Promise<void>;

  // Runs before a read of a picture ends, in no transaction, so between a step's read of new messages and
  // its write of them.
  picturing?: () => Promise<void>;

  // The files as the words read them, and as the agent does.
  readonly toWordsFiles: (files: AgentFiles) => Pick<ThreadFiles, 'readInfo'>;
  readonly toAgentFiles: (files: AgentFiles) => AgentFiles;
}

// Reads of a thread's files that a test can fail, or hold while something else happens.
export function createFileReads(): FileReads {
  const reads: FileReads = {
    isBroken: false,
    failed: 0,
    toWordsFiles: (files) => ({
      readInfo: async (threadID, fileID, wired) => {
        if (reads.isBroken) {
          reads.failed += 1;
          throw new Error('the files table was busy');
        }

        const info = await files.readInfo(threadID, fileID, wired);

        await reads.reading?.();

        return info;
      },
    }),
    toAgentFiles: (files) => ({
      readInfo: files.readInfo,
      readPicture: async (threadID, fileID, fit) => {
        const read = await files.readPicture(threadID, fileID, fit);

        await reads.picturing?.();

        return read;
      },
    }),
  };

  return reads;
}
