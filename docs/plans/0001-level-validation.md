<!-- markdownlint-disable ul-indent -- Prettier indents nested lists by 4 -->

# Plan: Level validation

- **Spec:** [0001](../specs/0001-level-validation.md)
- **Branch:** `feat/level-validation`
- **Status:** In progress

## Tree

```text
core ─┬─► A. level content ──────┐
      ├─► B. file ──► C. command ┤
      ├─► D. pull request ───────┼─► integration
      ├─► E. comment ────────────┤
      └─► F. GitHub ─────────────┘
```

All code is in `site/src/`: the validator in `validation/`, which knows nothing of GitHub, and the pull request check in `submission/`, which uses it. Tests sit next to the code as `<name>.test.ts`.

## Core contract

Node runs these files itself, so imports of our own files end in `.ts`, types are imported with `import type`, and enums and constructor parameter properties are not allowed. Only Node's own modules may be imported outside tests.

- **Files:**
    - `tsconfig.json`: add `allowImportingTsExtensions` and `erasableSyntaxOnly`.
    - `notch.toml`: add the Target `validate`, which runs `node site/src/validation/cli.ts`.
    - `site/src/validation/problem.ts`, complete, with its test:
        - `PROBLEM_SEVERITIES`: every code of the spec's table with its severity, `as const`.
        - `type Severity`, `type ProblemCode`, `interface Problem { severity, code, message }`.
        - `createProblem(code, message): Problem` looks up the severity.
        - `quote(value: unknown): string` is the only way to put anything from a level, a path or a pull request in a message. It gives one code span: `JSON.stringify` in backticks, with backticks in the value replaced by `'`, control, format and line separator characters written as `\u` escapes, and at most 200 characters of the value, so that a valid path always fits, followed by `…`. It handles every value that JSON can hold, and `undefined`.
        - `interface FileReport { path: string; problems: readonly Problem[] }` and `hasErrors(problems): boolean`.
    - `site/src/validation/minimal-level.fixture.ts`: `createMinimalLevel()` returns a new, freely changeable copy of the docs' `minimal-level.json` (MIT), and `encodeLevel(level: unknown): Uint8Array`.
    - `site/src/submission/pull-request-host.ts`: what the check needs from GitHub:

        ```ts
        export interface PullRequest {
            readonly author: string;
            readonly headSha: string;
            readonly baseRef: string;
            readonly changedFileCount: number;
        }

        export interface ChangedFile {
            readonly path: string;
            readonly isRemoved: boolean;
            /** The old path, only for a rename. */
            readonly previousPath?: string;
        }

        export interface TreeFile {
            readonly path: string;
            readonly sha: string;
            readonly size: number;
            /** False for a symbolic link or a submodule. */
            readonly isRegular: boolean;
        }

        export interface PullRequestHost {
            readPullRequest(): Promise<PullRequest>;
            /** Rejects if the host can't list everything. */
            listChangedFiles(): Promise<readonly ChangedFile[]>;
            /** Every file at a branch or commit. Rejects if the host can't list everything. */
            listFiles(ref: string): Promise<readonly TreeFile[]>;
            readBlob(sha: string): Promise<Uint8Array>;
            /** Dismisses every earlier approval by the bot. */
            dismissApprovals(): Promise<void>;
            /** Creates or updates the bot's one comment, or deletes it for undefined. */
            setComment(body: string | undefined): Promise<void>;
            /** Rejects with ApprovalNotAllowedError if the repository setting is off. */
            approve(commitSha: string): Promise<void>;
        }

        export class ApprovalNotAllowedError extends Error {}
        ```

    - `site/src/submission/verdict.ts`: `type Verdict = 'approved' | 'invalid' | 'needs-a-look' | 'no-levels'`.
- **Stubs:** core creates these with their final signature. The signature is frozen, and the body belongs to the task that owns the file.
    - A: `validateLevel(content: Uint8Array): Problem[]` in `validate-level.ts`, returns `[]`.
    - B: `checkFile(file: LevelFile, allPaths: readonly string[]): Promise<Problem[]>`, `isLevelPath(path: string): boolean` and `interface LevelFile { path: string; size: number; isRegular: boolean; read(): Promise<Uint8Array> }` in `check-file.ts`. `checkFile` returns `[]`. `isLevelPath` is complete: true for everything under `level/` except `level/LICENSE`.
    - D: `checkPullRequest(host: PullRequestHost): Promise<Verdict>` in `check-pull-request.ts`, rejects.
    - E: `renderComment(verdict: Exclude<Verdict, 'no-levels'>, reports: readonly FileReport[]): string` in `render-comment.ts`, returns `''`.
    - F: `createGitHubHost(options: GitHubOptions): PullRequestHost` with `interface GitHubOptions { apiUrl: string; repository: string; pullRequestNumber: number; token: string }` in `github-host.ts`, throws.
- **Verify:** `notch run lint build test`, and `node site/src/validation/problem.ts` runs without an error, which proves that Node accepts the syntax.
- [x] Done

## Tasks

### A. The content of a level gives the right problems

- **Needs:** core
- **Owns:** `site/src/validation/validate-level.ts`, `site/src/validation/validate-level.test.ts`, and any new `site/src/validation/level-*.ts` it splits off
- **Brief:** Implement `validateLevel` for the codes `json` to `unknown-type` of the spec's table. Size and path are not its job. Read the spec's Problems and Decisions, and the [level format](https://github.com/fbwg-tools/docs/blob/develop/content/level-format.md) and [ids](https://github.com/fbwg-tools/docs/blob/develop/content/ids.md).
    - Decode with a fatal `TextDecoder`, parse, and narrow from `unknown`. Stop after `json` or `not-a-level`. After that, run every check that can still be done. Nothing in the input may make it throw.
    - An id belongs to the tileset with the highest `firstgid` that is not above it. Recognise the tileset by the file name after the last `/` or `\` in `source`. Known local ids: `Ground.json` 0–14, `Chars.json` 0–8, `Objects.json` 0–7 and 10–15, `LargeObjects.json` 0–2. `Ground` takes ids of the first, `Chars` of the second, `Objects` of the last two. In `Ground`, 0 is empty.
    - Characters are local ids 0–3 of `Chars.json`: Fireboy's spawn, Watergirl's spawn, Fireboy's door, Watergirl's door.
    - Portals are local ids 0 and 1 of `LargeObjects.json`. Read `portalId` from `properties` as an object or as a list of `{ name, value }`. Missing is 0. The number 1 and the text `"1"` are different.
    - Liquids are local ids 5, 6, 7 and 14 of `Ground.json`. A run ends at the end of its row.
    - Types that need no id: `platform`, `window`, `cover`, `slider`, `hanging`, `pulley`, `roman`. An object has an id if `gid` is present, whatever its value.
    - An id of 2^29 or more comes from flipping: say so in the message, and how to fix it.
    - Messages are for players who are new to this: plain words, what is wrong, where (tile position, or Tiled's object id), and what to do if that is short. Everything from the file goes through `quote`.
    - Test each criterion under "The validator" except those on size, names and paths.
- **Verify:** `npx vitest run --config site/vite.config.ts validate-level`, `npx tsc --noEmit`, `npx eslint site`
- [x] Done

### B. A file in the wrong place, with a wrong name or too large gives the right problems

- **Needs:** core
- **Owns:** `site/src/validation/check-file.ts`, `site/src/validation/check-file.test.ts`
- **Brief:** Implement `checkFile` for `path`, `name`, `name-taken` and `too-large`, then add the problems of `validateLevel(await file.read())`. `allPaths` is every path under `level/` that will exist together, and may include the file itself.
    - `path`: not regular, or not `level/<maker>/<file>.json` with exactly three parts. Return only that problem, and don't call `read`. `level/Sam/.json` has an empty name, so it gives `name`, not `path`.
    - `name` and `name-taken` don't stop the other checks. `name-taken` compares only within the same maker folder.
    - Over 1,000,000 bytes: `too-large`, and don't call `read`.
    - A failing `read` rejects. It is not a problem of the level.
    - The stub of `validateLevel` may still return `[]`, so use valid levels in tests that reach it. Pad one with spaces for the size limits.
- **Verify:** `npx vitest run --config site/vite.config.ts check-file`, `npx tsc --noEmit`, `npx eslint site`
- [x] Done

### C. `notch run validate` checks every level in the repository

- **Needs:** B, whose path errors its tests use
- **Owns:** `site/src/validation/cli.ts`, `site/src/validation/cli.test.ts`
- **Brief:** A script that takes an optional repository root, by default the root of this repository found from `import.meta.dirname`. It walks `level/` without following symbolic links, runs `checkFile` on every file or link for which `isLevelPath` holds, and prints each file with problems, its problems with their severity, and a last line with the totals. Paths use `/` on every system. Print paths through `quote`, because a name can hold a newline, which could start a workflow command in CI.
    - Exit with 1 if there is an error, otherwise 0. A missing or empty `level/` is a success.
    - Test it as a process on temporary folders: no levels, only valid ones, a path error, a symbolic link to a file and to a folder. Leave the case with only warnings to integration, because it needs A.
- **Verify:** `npx vitest run --config site/vite.config.ts cli`, `notch run validate`, `npx tsc --noEmit`, `npx eslint site`
- [x] Done

### D. A pull request gets the right verdict, and the actions that go with it

- **Needs:** core
- **Owns:** `site/src/submission/check-pull-request.ts`, `site/src/submission/check-pull-request.test.ts`
- **Brief:** Implement `checkPullRequest` against `PullRequestHost`, in this order:
    1. Dismiss earlier approvals, before anything else.
    2. Read the pull request and its changed files. Reject if their number differs from `changedFileCount`.
    3. Split each rename into a deletion and an addition. Without any path for which `isLevelPath` holds, the verdict is `no-levels`.
    4. For each such path, check the owner: the second of at least three parts has to equal the author exactly, otherwise `owner`. For a path that isn't deleted, add the problems of `checkFile`. Take `sha`, `size` and `isRegular` from `listFiles(headSha)`, and reject if the path isn't there. `allPaths` is `listFiles(baseRef)` without the deleted paths, plus the added ones, limited to `level/`.
    5. Verdict: `invalid` with an error, else `needs-a-look` with another file or a `changedFileCount` above 100, else `approved`.
    6. Read the pull request again. If `headSha` has changed, reject without writing anything.
    7. Set the comment to `renderComment`, or to `undefined` for `no-levels`. Then, only for `approved`, approve the `headSha` that was checked.

    Any rejection of the host passes through, so nothing is approved after a failure. Write an in-memory host in the test that records what is written. Get errors from `owner`, since `checkFile` and `renderComment` may still be stubs. Test every criterion under "Pull requests" that this file decides, including 100 and 101 files.

- **Verify:** `npx vitest run --config site/vite.config.ts check-pull-request`, `npx tsc --noEmit`, `npx eslint site`
- [x] Done

### E. The comment explains the result, and can't be abused

- **Needs:** core
- **Owns:** `site/src/submission/render-comment.ts`, `site/src/submission/render-comment.test.ts`
- **Brief:** Implement `renderComment` as GitHub Markdown for a player who may be new to GitHub. Start with the result in one sentence, and what happens next: a maintainer merges it, the maker pushes a fix to the same branch, or a maintainer has to look. Don't say that the pull request _was_ approved, because that comes after the comment. Then list the problems per file, errors before warnings, without files that have none.
    - Paths go through `quote`. In a message, the parts between backticks are code spans from `quote`, and stay as they are. Escape everything outside them, so that a forgotten `quote` can't add a link, image, HTML or `@mention` either. A backslash doesn't stop a mention: put a zero-width space after the `@`.
    - GitHub refuses a comment over 65,536 characters. Stop at 60,000, between two problems, and say how many are left out and that `notch run validate` lists them all. Errors of every file come before warnings are left out.
    - Test with Markdown, HTML, backticks, newlines, links and mentions in paths and values, and with 100,000 problems.
- **Verify:** `npx vitest run --config site/vite.config.ts render-comment`, `npx tsc --noEmit`, `npx eslint site`
- [x] Done

### F. The check can talk to GitHub

- **Needs:** core
- **Owns:** `site/src/submission/github-host.ts`, `site/src/submission/github-host.test.ts`, `site/src/submission/fake-github.fixture.ts`
- **Brief:** Implement `createGitHubHost` with `fetch` on GitHub's REST API. Send the token, `Accept: application/vnd.github+json` and a generic `User-Agent`. Narrow every response from `unknown`. Every status that isn't a success rejects with the method, path and status, never the token. Follow pages of 100 until one isn't full.
    - Changed files: `GET /pulls/{n}/files`, at most 3,000. `removed` is a deletion, `renamed` has `previous_filename`. Ignore `previous_filename` for every other status, such as `copied`.
    - Files: `GET /git/trees/{ref}?recursive=1`, with the ref encoded. Reject if `truncated`. Leave out entries of type `tree`. Only the modes `100644` and `100755` are regular. A submodule has no size: use 0.
    - Blob: `GET /git/blobs/{sha}`, which is Base64.
    - Approvals: `GET /pulls/{n}/reviews`, those by `github-actions[bot]` with state `APPROVED`, each dismissed with `PUT …/reviews/{id}/dismissals` and a `message`.
    - Comment: `/issues/{n}/comments` and `/issues/comments/{id}`. Recognise ours by its author `github-actions[bot]` and a hidden HTML comment at the start, which this file adds. A comment by someone else with the same marker is not ours.
    - Approve: `POST /pulls/{n}/reviews` with `event: APPROVE` and `commit_id`. A 422 whose text says that GitHub Actions is not permitted to approve pull requests becomes `ApprovalNotAllowedError`, whose message names the setting **Allow GitHub Actions to create and approve pull requests**.
    - The fixture is a `node:http` server that holds a pull request, its files, trees, blobs, reviews and comments, answers these endpoints with pages, and can be told to fail or to refuse approvals. Integration uses it too.
- **Verify:** `npx vitest run --config site/vite.config.ts github-host`, `npx tsc --noEmit`, `npx eslint site`
- [x] Done

## Integration

- **Wires:**
    - `site/src/submission/main.ts`: reads `GITHUB_API_URL`, `GITHUB_REPOSITORY`, `GITHUB_TOKEN` and `PULL_REQUEST_NUMBER`, runs `checkPullRequest`, prints the verdict, and exits with 1 for `invalid` or any rejection.
    - `.github/workflows/validate-levels.yml`: on `pull_request_target` into `develop` for `opened`, `reopened`, `synchronize` and `edited`. Don't skip edits that leave the target branch alone: a skipped check would replace a red one, and could cancel a run that is needed. Permissions `contents: read` and `pull-requests: write`. One run per pull request number, and a new one cancels the old one. It checks out `ref: develop` with `persist-credentials: false`, sets up Node 26 without a cache, and runs `node site/src/submission/main.ts`. No `npm ci`. The number and token are passed through `env`, and nothing else from the event is used.
    - `.github/workflows/ci.yml`: add `validate` to the Targets.
    - `notch.toml`: remove `--passWithNoTests`, and that note from `AGENTS.md`.
    - `site/src/submission/submission.test.ts`: runs `main.ts` as a process against the fake GitHub.
    - Docs: `validate` in the table of `AGENTS.md`, a new `ARCHITECTURE.md`, and the repository setting under Development in `README.md`, which keeps saying that you can't submit yet.
- **Verify:**
    - Everything: `notch run --force --keep-going lint build test validate`.
    - "The validator": the tests of A and B, now without stubs. Fetch the docs' `minimal-level.json` again and compare it with the fixture.
    - "The command": the tests of C, plus one with only warnings. Check the last criterion in the CI run of the pushed branch.
    - "Pull requests": one case per criterion in `submission.test.ts`, with real levels, the real comment and several runs in a row against the same fake.
    - Safety: read the workflow once more against each point under Safety in the spec.
    - On GitHub itself: `pull_request_target` uses the workflow on the default branch, so this can't run on the feature's own pull request. Use the scratch repository `mosskernel/fwbg-levels-test`, which the user made for this and which may approve pull requests. Push the feature branch there as `develop`, and make that the default branch. It has no `RELEASE_TOKEN`, so ignore failures of the release workflows. Open a pull request there and walk through valid, broken, fixed, a changed `README.md`, a value with Markdown and a mention, a pull request whose target is changed to `develop`, and the setting off. Turn the setting back on afterwards. Look at the comment, check and approval each time.
- [x] Done

## Deviations

- **Core:** `.gitignore` now ignores `node_modules/` in every folder, because Vitest writes its cache to `site/node_modules/.vite/`.
- **D:** the check also rejects if the host lists the same path twice, because a page that shifts while listing could hide a file.
- **Integration:** this repository uses SHA-256 for its Git objects, and the scratch repository SHA-1, so the feature branch couldn't be pushed there as it is. Its history was converted with `git fast-export`, which gives the same files under other commit ids. Listing files and reading a blob through the API was also tried on this repository.
- **Integration:** the walk-through used branches in the scratch repository, not a fork.
