# Agent instructions

This repository collects custom levels from players, and holds the site that shows them. The site is a level browser for people and a JSON endpoint for the mod.

Follow CODING_STANDARDS.md for all code.

## Where things are

- `level/<GitHub username>/<level name>.json`: the submitted levels. They belong to their makers, so don't edit or reformat them.
- [site/](site/): all code, which is also everything that gets a Version.
- [CODING_STANDARDS.md](CODING_STANDARDS.md): how to write TypeScript here.
- `ARCHITECTURE.md`: the map of the code, once there is code to map.
- `GLOSSARY.md`: the domain language, once there is one.
- [docs/specs/](docs/specs/README.md): what each feature does and why.
- [docs/adr/](docs/adr/README.md): architecture decisions.
- `docs/reviews/`: working reports of reviews, ignored by git.

The level format is described in [fbwg-tools/docs](https://github.com/fbwg-tools/docs/blob/develop/content/level-format.md).

## Rules

- **Never commit files or code from the games**, such as their levels, tilesets or images.
- Don't copy code from FBWG-Editor or the mod without asking the user: they are AGPL, while code here is MIT.
- Pull requests from forks are untrusted. Never run their code, or put their text in a shell command, in a workflow that has a secret or a token that can write.

## Branches

- Branch features from `develop`, and squash-merge them back through a pull request. Levels are submitted to `develop` too.
- **Every push to `develop` deploys the site** to GitHub Pages.
- Use Conventional Commits. The release tooling reads them to pick the version and write the changelog.
- Only commits that change `site/` count for a release. The root Project is private, which keeps levels out of the version, the changelog and the description of the release pull request. So put code in `site/`, not in the root.
- CI opens the release pull request from `release/next` into `master`. Merge it with a merge commit, never a squash. Leave versions, tags and `CHANGELOG.md` to CI.

## Commands

Run `make dev-setup` once per clone. After that, from the root:

| Command            | Does                                                   |
| ------------------ | ------------------------------------------------------ |
| `notch run dev`    | runs the site locally with live reload                 |
| `notch run build`  | builds the site into `dist/`                           |
| `notch run test`   | runs every test                                        |
| `notch run lint`   | checks the types, code, formatting, Markdown and links |
| `notch run format` | formats everything                                     |
| `notch run clean`  | removes build output and caches                        |

The `test` Target passes without tests for now. Remove `--passWithNoTests` from `notch.toml` with the first test.
