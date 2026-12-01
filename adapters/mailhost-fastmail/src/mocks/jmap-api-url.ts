import { fastmailAPI } from '../fastmail-api';

// The mock answers on Fastmail's own origins, so a test of the server's wiring crosses the same
// origins that the credential store allows in a deployment.
export const jmapSessionURL = fastmailAPI.sessionURL;
export const jmapAPIURL = 'https://api.fastmail.com/jmap/api/';
export const jmapUploadURL = 'https://api.fastmail.com/jmap/upload/{accountId}/';

export const jmapDownloadURL =
  'https://www.fastmailusercontent.com/jmap/download/{accountId}/{blobId}/{name}?type={type}';
