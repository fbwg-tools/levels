<!-- markdownlint-disable ul-indent -- Prettier indents nested lists by 4 -->

# Architecture

Verified against 5bc8244 on 2027-01-02.

This repository holds the levels that players submit, and the code around them. All code is in `site/`: a validator that knows the rules for a level, a check that applies it to a pull request on GitHub, and the site, which is a page that lists the levels and an endpoint of static JSON files. Node runs the validator and the check as TypeScript, without a build. Vite builds the site, so there is no server.

The commands are in [AGENTS.md](AGENTS.md#commands).

## Layout

- [`site/src/validation/`](site/src/validation/): finds the problems in a level file, and knows nothing of GitHub.
    - [`check-file.ts`](site/src/validation/check-file.ts): checks the path, name and size of a file, then its content.
    - [`validate-level.ts`](site/src/validation/validate-level.ts): checks the content, with the `level-*.ts` files next to it.
    - [`problem.ts`](site/src/validation/problem.ts): every problem code with its severity, and `quote`, which makes untrusted text safe to show.
    - [`check-level-folder.ts`](site/src/validation/check-level-folder.ts): checks every file in `level/`, for `validate` and for the site.
    - [`cli.ts`](site/src/validation/cli.ts): `notch run validate`, which checks every level in the repository.
- [`site/src/submission/`](site/src/submission/): checks a pull request. Depends on `validation/`.
    - [`main.ts`](site/src/submission/main.ts): the entry point for the workflow.
    - [`check-pull-request.ts`](site/src/submission/check-pull-request.ts): decides the verdict, and what is written to the pull request.
    - [`pull-request-host.ts`](site/src/submission/pull-request-host.ts): what the check needs from GitHub, as an interface.
    - [`github-host.ts`](site/src/submission/github-host.ts): that interface on GitHub's REST API.
    - [`render-comment.ts`](site/src/submission/render-comment.ts): writes the comment.
- [`site/src/publishing/`](site/src/publishing/): puts the levels in the page and the endpoint. Runs in Node, inside Vite. Depends on `validation/`.
    - [`levels-plugin.ts`](site/src/publishing/levels-plugin.ts): the Vite plugins, for the build and for the dev server.
    - [`read-levels.ts`](site/src/publishing/read-levels.ts): decides which levels are published, and sorts them.
    - [`published-level.ts`](site/src/publishing/published-level.ts): a level as it is in the index, what its info file holds, and the URLs of both files.
    - [`render-levels.ts`](site/src/publishing/render-levels.ts): the HTML of the list, which the scripts and styles in `page/` rely on.
    - [`write-endpoint.ts`](site/src/publishing/write-endpoint.ts): the index, the copies of the levels, and their info files with the hashes.
- [`site/src/page/`](site/src/page/): what runs in the browser. Only its tests use `publishing/`, for the HTML.
    - [`main.ts`](site/src/page/main.ts): the entry point, which starts the other two.
    - [`search.ts`](site/src/page/search.ts): filters the list, and keeps the search in the URL.
    - [`copy-level.ts`](site/src/page/copy-level.ts): the **Copy JSON** buttons.
    - [`style.css`](site/src/page/style.css): the look, in both themes.
- [`site/index.html`](site/index.html): the page around the list, with a placeholder for the list.
- [`site/vite.config.ts`](site/vite.config.ts): builds the site into `dist/`, and configures Vitest.
- [`.github/workflows/`](.github/workflows/): CI, the check on pull requests, the deployment and the releases.
- `level/`: the levels. This is data, not code.

## Flow: a pull request with a level

1. [`validate-levels.yml`](.github/workflows/validate-levels.yml) runs on `pull_request_target`, checks out `develop` and starts `main.ts`.
2. [`main.ts`](site/src/submission/main.ts) reads the environment and creates the GitHub host.
3. [`check-pull-request.ts`](site/src/submission/check-pull-request.ts) dismisses the bot's earlier approval, and lists the changed files, and every file on both the pull request and its target branch.
4. [`check-file.ts`](site/src/validation/check-file.ts) and [`validate-level.ts`](site/src/validation/validate-level.ts) give the problems of each level, which is downloaded as data.
5. If the pull request still has the same commit, target branch and number of changed files as in step 3, [`render-comment.ts`](site/src/submission/render-comment.ts) writes the comment and the host posts it.
6. Only if every changed file is a level without errors, and there are at most 100, the host approves the commit that was checked. `main.ts` exits with 1 for an error or a check that failed.

## Flow: building the site

1. [`deploy.yml`](.github/workflows/deploy.yml) runs `notch run build` on every push to `develop`.
2. [`levels-plugin.ts`](site/src/publishing/levels-plugin.ts) lets [`read-levels.ts`](site/src/publishing/read-levels.ts) check every level again. One with an error is left out and printed, and doesn't stop the build.
3. Vite bundles `page/`, and then [`render-levels.ts`](site/src/publishing/render-levels.ts) gives the list that replaces the placeholder in `index.html`.
4. Once Vite has written `dist/`, [`write-endpoint.ts`](site/src/publishing/write-endpoint.ts) adds `api/v1/`: a copy of each level, byte for byte, an info file with the SHA-256 of those bytes, and last the index, which has the same hashes.
5. The workflow puts `dist/` on GitHub Pages.

In the browser, the list is already in the page. The scripts only hide what doesn't match, and load a level when it is copied. `notch run dev` does the same as the build, but reads the levels again for every request.

## Conventions

- Code in `page/` is bundled by Vite and runs in the browser, so it can't use Node. Everything else runs in Node.
- Everything in the page that needs JavaScript starts as `hidden`, and the scripts show it.
- Names and makers are escaped in HTML and encoded in URLs, because nothing limits the name of a maker's folder.
- Files that Node runs import each other with `.ts`, and use only Node's own modules. TypeScript that has to be compiled, such as an enum, doesn't work.
- Everything from a level, a path or a pull request goes through `quote` before it is in a message.
- A mistake in a level is a `Problem`. A check that can't be done throws, so it never looks like a mistake of the maker.
- Tests are next to the code as `<name>.test.ts`, and what they share is in `<name>.fixture.ts`. [`fake-github.fixture.ts`](site/src/submission/fake-github.fixture.ts) is a small GitHub on a local port.

## Hazards

- The fields and URLs below `api/v1/` are a promise to the mod. See [Endpoint](docs/specs/0002-level-browser.md#endpoint) and the [contract of the info files](docs/specs/0003-level-info.md#contract) before changing them.
- `validate-levels.yml` has a token that can write. It may never check out or run anything from the pull request. See [Safety](docs/specs/0001-level-validation.md#safety).
- GitHub takes `pull_request_target` workflows from the default branch, and this one runs the code on `develop`. A pull request that changes the check is judged by the old one, so try changes in a separate repository.
- Every push to `develop` deploys the site.
- Without the repository setting in the [README](README.md#development), approving fails, and so does the check.
