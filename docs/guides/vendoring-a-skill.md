# Vendoring a skill

Ask the assistant to use `skill.vendor` to copy a skill from a public GitHub repository at a pinned
commit. Review the skill before you merge the pull request into your definitions repository. If you
copy a skill by hand, record its upstream HTTPS URL and commit, then hash the copied files.

## Use `skill.vendor`

1. If your deployment is configured to export definitions, give the assistant the HTTPS repository
   URL, the skill folder's path from the repository root, and the full commit SHA. Expect a link to
   a pull request with the skill files and lock entry.
2. Read the files and the review report in the pull request. Check the pinned commit, the commands
   the skill runs, and the destinations it contacts. If you see a note about the conversation's
   skill list, add the skill to that list before merging.
3. Merge the pull request when you approve the change. After nixie loads the merged definitions,
   check `skillChanges` in the seed record. Expect a newly loaded skill under `added` and an
   existing skill whose loaded files changed under `changed`.

## Vendor by hand

Start in your definitions checkout. Check that `nixie.yaml` uses a supported `format` from 2
through 7. Run the hash command in Bash with Perl and `sha256sum`.

1. Copy the skill folder from the upstream commit into `skills/<name>/`. If you are updating a
   vendored skill, remove files absent from the new upstream version. Match the folder name to the
   skill's `name` field and use LF line endings.
2. From the definitions root, hash the copied folder. Replace `<name>` with the skill's name.

   ```bash
   (
     set -eo pipefail
     cd "skills/<name>"
     {
       printf 'nixie-definitions-v1\n'
       find . -type f ! -path '*/.*' -print0 |
         perl -CS -MEncode -0 -e 'print sort { encode("UTF-16BE", $a) cmp encode("UTF-16BE", $b) } <STDIN>' |
         while IFS= read -r -d '' file; do
           bytes=$(wc -c < "$file" | tr -d ' ')
           hash=$(sha256sum < "$file" | cut -d' ' -f1)
           printf '%s\t%s\t%s\n' "${file#./}" "$bytes" "$hash"
         done
     } | sha256sum | cut -d' ' -f1
   )
   ```

   Expect one line of 64 lowercase hex characters.

3. Add or replace the skill's entry in `skills/skills.lock.json`. Keep the other entries. Use the
   upstream HTTPS URL and folder path, the full commit SHA, and the hash from step 2.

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
   destinations in the diff. If you use an explicit conversation skill list, add the skill there so
   nixie can load it in conversation.
5. Merge the pull request when you approve the change. Check the seed record as in step 3 of
   [Use `skill.vendor`](#use-skillvendor).

For seed refusals and conversation skill lists, see
[how nixie loads skills](../architecture/core/definitions.md#skills).
