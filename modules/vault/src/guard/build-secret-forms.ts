// Every shape in which a page, a URL, a form body or a file can carry a secret: as it is, percent-
// encoded in upper and lower case hex, form-encoded, escaped for JSON, and escaped for HTML.
export function buildSecretForms(secret: string): readonly string[] {
  if (secret === '') {
    return [];
  }

  const percent = encodeURIComponent(secret);

  const form = new URLSearchParams({ x: secret }).toString().slice(2);

  return [
    ...new Set([
      secret,
      percent,
      lowerHex(percent),
      form,
      lowerHex(form),
      JSON.stringify(secret).slice(1, -1),
      escapeHTML(secret),
    ]),
  ];
}

function lowerHex(text: string): string {
  return text.replaceAll(/%[0-9A-F]{2}/gu, (escape) => escape.toLowerCase());
}

function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
