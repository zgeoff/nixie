import { pinnedSource } from './pinned-source';
import { requirePinnedText } from './require-pinned-text';

export interface PinnedSources {
  sourceText: string;
  licenseText: string;
}

// Downloads the upstream rule file and its licence at the pinned commit, and throws when the SHA-256
// of either is not the pinned one.
export async function readPinnedSources(): Promise<PinnedSources> {
  const [sourceText, licenseText] = await Promise.all([
    readRawFile(pinnedSource.rulesPath, pinnedSource.rulesSha256),
    readRawFile(pinnedSource.licensePath, pinnedSource.licenseSha256),
  ]);

  return { sourceText, licenseText };
}

async function readRawFile(path: string, sha256: string): Promise<string> {
  const url = `https://raw.githubusercontent.com/${pinnedSource.repository}/${pinnedSource.commit}/${path}`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }

  const text = await response.text();

  return requirePinnedText(text, `${path} at ${pinnedSource.commit}`, sha256);
}
