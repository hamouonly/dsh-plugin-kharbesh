# Kharbesh for DeepSeek Harness

A DeepSeek Harness bundle that exposes model-callable tools for the fixed repository
[`hamouonly/tahadi-t](https://github.com/hamouonly/tahadi-t).

## What it provides

Read-only tools:
- `kharbesh_repo_info` — repository metadata and default branch.
- `kharbesh_list_files` — tracked file paths, optionally filtered by directory/ref.
- `kharbesh_read_file` — read a repository text file.
- `kharbesh_search_code` — search code in the repository.
- `kharbesh_list_pull_requests` — list pull requests.

Write tools (disabled unless explicitly enabled):
- `kharbesh_create_branch`
- `kharbesh_put_file` — create/update a file and commit it.
- `kharbesh_create_pull_request`

The plugin is deliberately scoped to `hamouonly/tahadi-t`; callers cannot select an arbitrary repository.

## Install from GitHub

Install the bundle into your chosen DSH profile:

```bash
dsh plugin --profile default add github:hamouonly/dsh-plugin-kharbesh#<commit-sha>
```

Replace `<commit-sha>` with the commit you reviewed. To use the default profile, follow your DSH version's default-profile convention or omit `--profile default`:

```bash
dsh plugin add github:hamouonly/dsh-plugin-kharbesh#<commit-sha>
```

This package ships plain JavaScript and has no install/build lifecycle script, so Git installation does not need a pnpm build-script allowlist.

## GitHub authentication

Set `GITHUB_TOKEN` (or `GH_TOKEN`) in the environment of the DSH process. A fine-grained GitHub token scoped only to `hamouonly/tahadi-t` is recommended.

For reading repository contents and pull requests, grant read access to:
- Contents
- Pull requests
- Metadata (read-only; normally implicit)

For write operations, additionally grant:
- Contents: Read and write
- Pull requests: Read and write

Do not put the token in chat, source files, the profile manifest, or commit history.

## Enable write operations

All write tools are disabled by default. After reviewing this source and configuring the scoped token, explicitly enable them in the DSH process environment:

```bash
KHARBESH_ALLOW_WRITES=true
```

Every write tool also requires a `confirm: true` argument. This is an additional tool-level guard, not a substitute for reviewing each proposed change. Keep writes disabled if you only need repository analysis.

## Safety and limitations

- The tools only target `hamouonly/tahadi-t`.
- File reads are capped at 30,000 characters.
- Code search follows GitHub's code-search API and its authentication/rate-limit rules.
- Direct commits to the repository default branch are blocked; create a feature branch and open a pull request instead. GitHub writes do not deploy Workers, publish OTA updates, or build APKs.
- Review diffs and CI results before merging. Never give an agent a token with broader permissions than required.

## Development

- `package.json` declares the DSH bundle through `dsh.bundle.patch`.
- `cordis.patch.yml` mounts the plugin.
- `index.js` registers the GitHub tools through the Harness `tools` service.
- Run `node --check index.js` to verify JavaScript syntax (Node.js 20+).
