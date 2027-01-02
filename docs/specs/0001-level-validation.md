# 0001. Level validation

- **Status:** Implemented
- **Date:** 2026-12-30

## Problem

Anyone can open a pull request with a level, but CI only checks and builds the site. A maintainer has to open each file to see whether it is in the right place and whether the mod can load it. Until then, the submitter, often a player who is new to GitHub, hears nothing.

Merging into `develop` puts a level online right away, so a broken level that slips through reaches players.

## Behaviour

Every pull request into `develop` is checked when it is opened, reopened, edited or pushed to. An edit counts because it can change the target branch to `develop`. The check looks at the files that the pull request changes, and ends in one of four results:

| Result           | When                                                        | Check | Comment                                 | Approval |
| ---------------- | ----------------------------------------------------------- | ----- | --------------------------------------- | -------- |
| **Approved**     | only the author's own levels changed, without errors        | green | says so, and lists any warnings         | yes      |
| **Invalid**      | at least one error                                          | red   | lists every error and warning, per file | no       |
| **Needs a look** | no errors, but files other than levels changed too          | green | says that a maintainer has to look      | no       |
| **No levels**    | nothing under `level/` changed, or only `level/LICENSE` did | green | none                                    | no       |

An approval is a review by `github-actions[bot]`. A maintainer still merges, and judges what a program can't, such as an offensive name or a level that can't be finished.

A pull request may add, update, rename and delete any number of the author's own levels, up to 100 files. With more, the result is at best _Needs a look_.

**A mistake, then a fix.** Player `Sam` opens a pull request with `level/Sam/Lava Maze.json`, which has no door for Watergirl and one portal without a partner. The check turns red, and one comment names both problems. Sam pushes a fix. The same comment now says that the level is valid, the check turns green, and the pull request is approved.

**A change after approval.** Sam pushes again, and breaks the level. The earlier approval is dismissed, the comment lists the new problem, and the check is red.

**Someone else's level.** Sam changes `level/Alex/Tower.json`. That is an error, even if the level itself is valid.

The same rules can be run locally with `notch run validate`, on every level in the repository. Normal CI runs it too, so tightening a rule shows which existing levels break it.

## Out of scope

- Merging. A maintainer does that.
- Checking whether a level can be finished, or is any good.
- Judging the text in a level or its name.
- A title, a target game or other data next to the level.
- Checking whether `Ground` is the first tile layer, and whether hints are complete. The mod removes incomplete hints itself.
- Opening submissions: the README keeps saying that you can't submit yet until the site is there.
- Making the check or a review required before merging.

## Contract

### Paths

A level is a regular file, not a symbolic link, at `level/<maker>/<name>.json`:

- `<maker>` is the GitHub username of the pull request's author, spelled exactly as GitHub shows it, capitals included.
- `<name>` is 1 to 64 characters: `A`–`Z`, `a`–`z`, `0`–`9`, space, `-` and `_`. It starts and ends with a letter or digit.
- Two levels of one maker may not differ only in capitals, because Windows and macOS can't hold both.
- The file is at most 1 MB (1,000,000 bytes).

`level/LICENSE` is not a level, and counts as another file. Everything else under `level/` has to be a level. For a renamed level, both the old and the new path have to belong to the author. For a deleted level only the maker is checked.

### Problems

The validator turns the text of a level into a list of problems. A **problem** has a `severity` (`error` or `warning`), a `code`, and a `message` in plain words that says what is wrong and, where possible, where. It reports every problem it can find, not just the first. Only errors make a level invalid.

| Code              | Severity | Problem                                                                           |
| ----------------- | -------- | --------------------------------------------------------------------------------- |
| `path`            | error    | The file is under `level/`, but not a regular file at `level/<maker>/<name>.json` |
| `name`            | error    | The level name breaks the rules above                                             |
| `name-taken`      | error    | Another level of the maker differs only in capitals                               |
| `owner`           | error    | The folder isn't that of the author. Only checked on a pull request               |
| `too-large`       | error    | The file is over 1 MB. Its content isn't checked                                  |
| `json`            | error    | The file is not valid JSON                                                        |
| `not-a-level`     | error    | The JSON is not an object with the lists `layers` and `tilesets`                  |
| `layer`           | error    | `Ground`, `Chars` or `Objects` is missing or has the wrong type                   |
| `ground-encoding` | error    | The `data` of `Ground` is not a plain list                                        |
| `ground-size`     | error    | `data` doesn't hold exactly `width × height` whole numbers of 0 or more           |
| `chars-tileset`   | error    | The tileset `Chars.json` is missing                                               |
| `character`       | error    | A spawn or door of Fireboy or Watergirl is missing. One problem for each          |
| `portal-pair`     | error    | A `portalId` belongs to one portal, or to more than two                           |
| `narrow-pool`     | warning  | A pool is less than 3 tiles wide                                                  |
| `unknown-id`      | warning  | A tile or object has an id that its layer doesn't know                            |
| `unknown-type`    | warning  | An object without an id in `Objects` has no type, or one that is not known        |

How to read a level:

- The [level format](https://github.com/fbwg-tools/docs/blob/develop/content/level-format.md) and the [ids](https://github.com/fbwg-tools/docs/blob/develop/content/ids.md) say what is known. An id is always read through the `firstgid` of its tileset, and a tileset is recognised by the file name in `source`.
- What either game knows is known, so a fairy is fine.
- Both forms of `properties` are read. A portal without a `portalId` has 0, its default.
- A pool is a horizontal run of the same liquid tile: water, lava, goo or frozen water.
- An id that comes from flipping an object is unknown.
- Ids that are unknown for the same reason are one warning per id, with a count, so that one mistake doesn't fill the comment.

### Commands and workflow

- `notch run validate` checks every file under `level/`, except `level/LICENSE`. It prints the problems per file and fails if there is an error. No levels at all is a success.
- Normal CI runs `validate` next to `lint`, `build` and `test`.
- A separate workflow handles pull requests into `develop`. It runs on `pull_request_target`, with read access to the contents and write access to pull requests.

### Safety

The separate workflow has a token that can write, while pull requests are untrusted:

- It runs only code from `develop`. It never checks out, installs or runs anything from the pull request, so a pull request that changes the rules is judged by the old ones.
- It fetches the changed files through the GitHub API, and handles them only as data.
- Names and text from the pull request never end up in a shell command.
- In the comment they are escaped, so they can't add links, images or formatting, or notify people.
- An approval is tied to the commit that was checked. If the pull request has moved on, that run doesn't approve.
- Each run first dismisses the bot's earlier approval.

If the check itself fails, for example because GitHub doesn't respond, the check is red and nothing is approved. It doesn't claim that the level is invalid.

### Repository setting

A maintainer has to turn on **Allow GitHub Actions to create and approve pull requests** for the repository, and possibly for the organisation first. While it is off, the comment still gives the result, but the check fails with a message that names this setting.

## Decisions

- **Approve, but don't merge.** Every merge goes online, and a program can't judge everything.
- **The mod's own checks are errors, and so are the size of `Ground` and portal pairs.** The games' code can't handle a portal without a partner. The other rules from the docs are warnings: the games skip unknown types, and what a narrow pool does is unknown.
- **`pull_request_target` instead of `pull_request`.** A normal run for a fork only gets a token that can read, so it can't comment or approve. A second workflow that waits for the first also works, but has to pass data from an untrusted run to a trusted one, which is more to get wrong.
- **`github-actions[bot]` approves**, so there is no app or secret to manage. The setting it needs applies to every workflow here, but runs for forks still can't write.
- **One comment that is updated**, instead of a new one or a review for every push.
- **The validator is written from the docs**, not copied from the mod, which is AGPL.
- **Assumption:** after changing their GitHub username, a maker asks a maintainer to move their levels.
- **Assumption:** draft pull requests are treated like any other.

How the plan reads this spec where it left room:

- **Node runs the TypeScript directly**, without a build or any package. So the workflow with the token that can write installs nothing.
- **Without levels, the result is always _No levels_**, however many files changed. Errors come before _Needs a look_, also with more than 100 files.
- **A rename is a deletion of the old path and an addition of the new one.** A copy is only an addition. Deleting a file under `level/` that is in no maker's folder is an `owner` error.
- **`name-taken` compares with `develop` as it would be after the merge**, so it also sees levels that were merged after the branch was made.
- **A file with a `path` error isn't read.** One with another path problem is, so that its maker hears everything at once.
- **Text that isn't valid UTF-8 is a `json` error.** A byte order mark is allowed.
- **Entries of `layers` or `tilesets` that aren't objects give `not-a-level`**, and an `objects` that isn't a list of objects gives `layer`. They are errors, because a game would trip over them.
- **Of layers with the same name, the first one counts.**
- **A check that can't be done is skipped, not failed.** Without the `Chars` layer or a usable `Chars.json`, there are no `character` problems and the ids in `Chars` aren't judged. Without a correct `Ground` size, pools aren't judged. This keeps one mistake from giving many problems.
- **A `firstgid` that isn't a whole number of 1 or more makes its tileset unusable**, as if it was missing.
- **`width` and `height` are those of the map.** If they aren't whole numbers of 1 or more, that is `ground-size`.
- **The unused ids 8 and 9 of `Objects.json` are unknown.** So is an object in `Chars` without an id. Unknown types are grouped with a count, like ids.
- **A pool that is several rows deep is a run per row**, and water and frozen water are different tiles.
- **Positions in messages count from 0**, like in Tiled.
- **An outdated run writes nothing more and fails.** It is outdated if the last commit, the target branch or the number of changed files is different at the end. The run for the newer commit gives the result.
- **When a pull request no longer has levels, its comment is deleted**, because it would describe an older push.
- **Every edit runs the whole check**, also when only the title changed. Skipping those would replace a red check with a skipped one.
- **Known limitation:** GitHub refuses comments over 65,536 characters, so a longer one is cut off. It says how many problems are left out, and leaves out warnings first.
- **If GitHub doesn't list every changed file, the check fails.** It lists at most 3,000. It also fails if GitHub lists a path twice, because a list that shifts while it is read could hide a file.
- **Text from a level can't start a workflow command in the log of CI.** GitHub's runner still reads the old form `##[command]` anywhere in a line, so messages show `##[` as `\u0023#[`.
- **Known limitation:** there is no maximum to the number of levels in a pull request, or to the problems that are kept. About 100 levels made to give as many warnings as possible can use up the memory, and about 1,000 levels the hourly limit of GitHub's API. The check is then red and nothing is approved.

## Acceptance criteria

The validator:

- [x] The [minimal level](https://github.com/fbwg-tools/docs/blob/develop/examples/minimal-level.json) from the docs has no problems.
- [x] A level with its tilesets in another order and with other `firstgid`s has no problems.
- [x] For each code in the table, a level with only that mistake gives exactly that code and severity.
- [x] A level without a spawn for Fireboy and a door for Watergirl gives two `character` problems, which name them.
- [x] A level that lacks a door and has a portal without a partner gives both problems.
- [x] `Ground` data that is one number short or one too long gives `ground-size`. Exactly `width × height` doesn't.
- [x] One or three portals with the same `portalId` give `portal-pair`. Two don't, with `properties` in either form. Two portals without a `portalId` don't either.
- [x] A pool of 2 tiles gives `narrow-pool`. One of 3 doesn't.
- [x] A fairy gives no problem.
- [x] JSON that is `null`, a list or a number gives `not-a-level`, and doesn't crash the validator.
- [x] Layers, tilesets or objects of an unexpected type give problems, and don't crash the validator.
- [x] A file of 1,000,000 bytes is checked. One of 1,000,001 bytes gives `too-large`.
- [x] Names of 1 and 64 characters are allowed. An empty name, 65 characters, `Château`, `a.b`, and a space at the start or end give `name`.
- [x] `level/Sam.json`, `level/Sam/a/b.json`, `level/Sam/a.txt` and a symbolic link give `path`.

The command:

- [x] `notch run validate` succeeds without levels, and with levels that only have warnings.
- [x] It fails if one level has an error, and prints the file and the message.
- [x] CI runs it on every push and pull request.

Pull requests:

- [x] One that adds, updates, renames or deletes only valid levels of the author is approved, with a green check.
- [x] One with an invalid level isn't approved. Its check is red, and one comment lists every problem per file.
- [x] One with a level in another maker's folder, or with the author's name in other capitals, gives `owner` and isn't approved. So does deleting another maker's level, or renaming it into the author's folder.
- [x] One that changes a valid level and `README.md` isn't approved, and its check is green.
- [x] One without levels gets no comment and no approval, and its check is green.
- [x] One with 100 valid levels is approved. One with 101 isn't.
- [x] A push to an approved pull request dismisses the approval. If the levels are still valid, it is approved again.
- [x] One whose target branch is changed to `develop` is checked.
- [x] After several pushes there is still one comment, which describes the last one.
- [x] A level name or a value in a level with Markdown, HTML or an `@mention` shows up as plain text in the comment.
- [x] A run for a commit that is no longer the last one doesn't approve.
- [x] If the GitHub API fails, the check is red, and nothing is approved.
- [x] If Actions may not approve, the check fails and names the setting.
