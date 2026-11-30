import { readCodeFile, readCodeFileEntry } from '@heynixie/connectors/code';
import { readMessageTimeZone } from '@heynixie/connectors/time';
import {
  collectPageParts,
  fitFetchedImage,
  formatLinkTag,
  getPageSession,
  renderLinkedText,
  writeHitLinks,
} from '@heynixie/connectors/web';
import type { GoogleToolkit } from '../gmail/types';

// The Google tools' toolkit over the connectors module's own reads, as the server fills it.
export function buildTestToolkit(): GoogleToolkit {
  return {
    collectPageParts,
    fitFetchedImage,
    renderLinkedText,
    formatLinkTag,
    writeHitLinks: (log, run, urls) => writeHitLinks(log, getPageSession(run), urls),
    readCodeFile,
    readCodeFileEntry,
    readMessageTimeZone,
  };
}
