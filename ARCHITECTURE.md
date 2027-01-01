<!-- markdownlint-disable ul-indent -- Prettier indents nested lists by 4 -->

# Architecture

Verified against c4b7f98 on 2026-12-30.

This repository holds the levels that players submit, and the code around them. All code is in `site/`: a validator that knows the rules for a level, a check that applies it to a pull request on GitHub, and the site, which is only a placeholder page for now. Node runs the validator and the check as TypeScript, without a build.

The commands are in [AGENTS.md](AGENTS.md#commands).

## Layout

- [`site/src/validation/`](site/src/validation/): finds the problems in a level file, and knows nothing of GitHub.
    - [`check-file.ts`](site/src/validation/check-file.ts): checks the path, name and size of a file, then its content.
    - [`validate-level.ts`](site/src/validation/validate-level.ts): checks the content, with the `level-*.ts` files next to it.
    - [`problem.ts`](site/src/validation/problem.ts): every problem code with its severity, and `quote`, which makes untrusted text safe to show.
    - [`cli.ts`](site/src/validation/cli.ts): `notch run validate`, which checks every level in the repository.
- [`site/src/submission/`](site/src/submission/): checks a pull request. Depends on `validation/`.
    - [`main.ts`](site/src/submission/main.ts): the entry point for the workflow.
    - [`check-pull-request.ts`](site/src/submission/check-pull-request.ts): decides the verdict, and what is written to the pull request.
    - [`pull-request-host.ts`](site/src/submission/pull-request-host.ts): what the check needs from GitHub, as an interface.
    - [`github-host.ts`](site/src/submission/github-host.ts): that interface on GitHub's REST API.
    - [`render-comment.ts`](site/src/submission/render-comment.ts): writes the comment.
- [`site/index.html`](site/index.html) and [`site/vite.config.ts`](site/vite.config.ts): the site, which Vite builds into `dist/`.
- [`.github/workflows/`](.github/workflows/): CI, the check on pull requests, the deployment and the releases.
- `level/`: the levels. This is data, not code.

## Flow: a pull request with a level

1. [`validate-levels.yml`](.github/workflows/validate-levels.yml) runs on `pull_request_target`, checks out `develop` and starts `main.ts`.
2. [`main.ts`](site/src/submission/main.ts) reads the environment and creates the GitHub host.
3. [`check-pull-request.ts`](site/src/submission/check-pull-request.ts) dismisses the bot's earlier approval, and lists the changed files, and every file on both the pull request and its target branch.
4. [`check-file.ts`](site/src/validation/check-file.ts) and [`validate-level.ts`](site/src/validation/validate-level.ts) give the problems of each level, which is downloaded as data.
5. If the pull request still has the same commit, target branch and number of changed files as in step 3, [`render-comment.ts`](site/src/submission/render-comment.ts) writes the comment and the host posts it.
6. Only if every changed file is a level without errors, and there are at most 100, the host approves the commit that was checked. `main.ts` exits with 1 for an error or a check that failed.

## Conventions

- Files that Node runs import each other with `.ts`, and use only Node's own modules. TypeScript that has to be compiled, such as an enum, doesn't work.
- Everything from a level, a path or a pull request goes through `quote` before it is in a message.
- A mistake in a level is a `Problem`. A check that can't be done throws, so it never looks like a mistake of the maker.
- Tests are next to the code as `<name>.test.ts`, and what they share is in `<name>.fixture.ts`. [`fake-github.fixture.ts`](site/src/submission/fake-github.fixture.ts) is a small GitHub on a local port.

## Hazards

- `validate-levels.yml` has a token that can write. It may never check out or run anything from the pull request. See [Safety](docs/specs/0001-level-validation.md#safety).
- GitHub takes `pull_request_target` workflows from the default branch, and this one runs the code on `develop`. A pull request that changes the check is judged by the old one, so try changes in a separate repository.
- Every push to `develop` deploys the site.
- Without the repository setting in the [README](README.md#development), approving fails, and so does the check.
