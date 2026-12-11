const [command, flag, format, path] = process.argv.slice(2);

if (command !== 'decrypt' || flag !== '--output-type' || format !== 'json' || path === undefined) {
  process.stderr.write('usage: decrypt --output-type json <file>\n');
  process.exit(2);
}

// A test that boots nixie against a real impd hands its token over in this variable, so the token
// never reaches the secrets file on disk.
const impdToken = process.env['NIXIE_TEST_IMPD_TOKEN'] ?? '';

try {
  const text = await Bun.file(path).text();

  const parsed: unknown = Bun.YAML.parse(text);

  const secrets =
    impdToken !== '' && typeof parsed === 'object' && parsed !== null
      ? { ...parsed, impd_token: impdToken }
      : parsed;

  process.stdout.write(JSON.stringify(secrets));
} catch (error) {
  process.stderr.write(`Error decrypting file: ${String(error)}\n`);
  process.exit(1);
}
