// What a client posts to upload a file, with its length said first.
export function buildUpload(mediaType: string, body: Uint8Array<ArrayBuffer>): RequestInit {
  return {
    method: 'POST',
    body,
    headers: { 'content-type': mediaType, 'content-length': String(body.byteLength) },
  };
}
