# Vendoring a skill

If you've configured definitions export, use `skill.vendor` to copy a skill from a public GitHub
repository at a pinned commit. Ask the assistant to call the tool in conversation. Review the skill
before you merge the pull request into your definitions repository. If you copy a skill by hand,
record its upstream HTTPS URL and commit, then hash the copied files.

## Use `skill.vendor`

1. Give the assistant the HTTPS repository URL, the skill folder's path from the repository root,
   and the full lowercase commit SHA. If vendoring succeeds, expect a link to a pull request with
   the skill files and lock entry.
2. Read the files and the review report in the pull request. Check the pinned commit and look for
   commands and destinations in the files. If nixie asks you to add the skill to the conversation's
   `skills` list, add it before merging.
3. Merge the pull request when you approve the change. After nixie loads the merged definitions,
   check `skillChanges` in the seed record. Look under `added` for new skill names and under
   `changed` for the names of skills whose hash in force changed.

## Vendor by hand

Start in your definitions checkout. Check that `nixie.yaml` uses a supported `format` from 2
through 7. Run the hash command in Bash with Perl and `sha256sum`.

1. Copy the upstream skill's regular UTF-8 files at the pinned commit into `skills/<name>/`. Skip
   dot-prefixed names. When you update a skill, remove files missing from the new version. Name the
   folder after the skill's `name` field.
2. From the definitions root, hash the copied folder. Replace `<name>` with the skill's name.

   ```bash
   (
     set -eo pipefail
     cd "./skills/<name>"
     {
       printf 'nixie-definitions-v1\n'
       find . -type f ! -path '*/.*' -print0 |
         perl -CS -MEncode -0 -e 'print sort { encode("UTF-16BE", $a) cmp encode("UTF-16BE", $b) } <STDIN>' |
         while IFS= read -r -d '' file; do
           bytes=$(perl -pe 's/\r\n/\n/g' < "$file" | wc -c | tr -d ' ')
           hash=$(perl -pe 's/\r\n/\n/g' < "$file" | sha256sum | cut -d' ' -f1)
           printf '%s\t%s\t%s\n' "${file#./}" "$bytes" "$hash"
         done
     } | sha256sum | cut -d' ' -f1
   )
   ```

   Expect one line of 64 lowercase hex characters.

3. Add or replace the entry in `skills/skills.lock.json`. Keep the other entries. Use the upstream
   HTTPS URL and folder path, the full lowercase commit SHA, and the hash from step 2.

   ```json
   {
     "tide-tables": {
       "source": "https://github.com/example/skills",
       "path": "skills/tide-tables",
       "commit": "<full_commit_sha>",
       "contentHash": "<content_hash>"
     }
   }
   ```

4. Open a pull request with the skill files and lock entry. Check the pinned commit, commands and
   destinations in the diff. If you list conversation `skills` in `nixie.yaml`, add the skill to
   that list so new conversations can load it.
5. Merge the pull request when you approve the change. Check the seed record as in step 3 of
   [Use `skill.vendor`](#use-skillvendor).

For seed refusals and conversation skill lists, see
[how nixie loads skills](../architecture/core/definitions.md#skills).
