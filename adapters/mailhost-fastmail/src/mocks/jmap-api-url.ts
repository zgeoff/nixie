import { fastmailAPI } from '../fastmail-api';

// The mock answers on the origins a live Fastmail session names, so a test of the server's wiring
// crosses the same origins that the credential store allows in a deployment. A live session names a
// regional API host under api.fastmail.com, not api.fastmail.com itself.
export const jmapSessionURL = fastmailAPI.sessionURL;
export const jmapAPIURL = 'https://ams.api.fastmail.com/jmap/api/';
export const jmapUploadURL = 'https://ams.api.fastmail.com/jmap/upload/{accountId}/';

export const jmapDownloadURL =
  'https://www.fastmailusercontent.com/jmap/download/{accountId}/{blobId}/{name}?type={type}';
