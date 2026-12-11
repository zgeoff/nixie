import { fastmailAPI } from '../fastmail-api';

// The mock answers on the regional API and download hosts that a live Fastmail session names, so a
// test of the server's wiring crosses the origins the credential store allows in a deployment.
export const jmapSessionURL = fastmailAPI.sessionURL;
export const jmapAPIURL = 'https://ams.api.fastmail.com/jmap/api/';
export const jmapUploadURL = 'https://ams.api.fastmail.com/jmap/upload/{accountId}/';

export const jmapDownloadURL =
  'https://ams-www.fastmailusercontent.com/jmap/download/{accountId}/{blobId}/{name}?type={type}';
