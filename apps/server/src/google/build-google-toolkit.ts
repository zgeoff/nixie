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
import type { GoogleToolkit } from '@heynixie/google';

// The reads of the connectors module that the Google tools use, which the adapter takes as a port
// so that it depends on the connections module alone.
export function buildGoogleToolkit(): GoogleToolkit {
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
