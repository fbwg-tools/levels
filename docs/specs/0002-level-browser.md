# 0002. Level browser and endpoint

- **Status:** Implemented
- **Date:** 2027-01-01

## Problem

A merged level goes nowhere: the site is a placeholder page. Players can only find each other's levels by digging through a GitHub repository, and makers see no result of their work. The mod has nothing to load levels from, so players have to get hold of a file themselves.

## Behaviour

Every push to `develop` builds two things from `level/`, and puts them online together:

- a **page** that lists all levels, where anyone can search by name and maker;
- an **endpoint**: static JSON files that list the levels and hold the levels themselves.

**Finding a level.** Alex opens the site, types `lava`, and sees _Lava Maze_ by Sam. Alex downloads it, and opens the file in the mod. Or Alex copies the JSON, and pastes it into the mod.

**Sharing a maker.** Sam clicks their own name, and sends the URL of that page to a friend, who sees only Sam's levels.

**Loading from the mod, later.** The mod requests the index and shows the names and makers. When the player picks a level, it requests only that level.

**A bad level.** A rule is tightened, and an older level now has an error. The build leaves it out of both the page and the endpoint, and names it in its log. All other levels go online as usual. CI on `develop` is red, because `validate` fails.

## Out of scope

- Loading levels in the mod. That is a feature of the mod, built on this endpoint.
- Previews of levels.
- Which game a level is for. The index can get a field for it later.
- A title, description or date for a level.
- Playing in the browser, ratings, comments and accounts.
- Searching on the server. The site is only static files, so clients filter the index themselves.
- Updating the [docs](https://github.com/fbwg-tools/docs), which are in another repository.

## Contract

### Published levels

A level is published if [validation](0001-level-validation.md#problems) gives it no errors. Warnings don't matter. Its name and maker come from its path, `level/<maker>/<name>.json`.

Everywhere, levels are sorted by name and then by maker, ignoring capitals.

### Endpoint

All URLs are below `https://fbwg-tools.github.io/levels/`.

| File                                | Holds                                                 |
| ----------------------------------- | ----------------------------------------------------- |
| `api/v1/levels.json`                | the **index**: every published level, without content |
| `api/v1/levels/<maker>/<name>.json` | one level, byte for byte as it was submitted          |

The index:

```json
{
    "levels": [{ "name": "Lava Maze", "maker": "Sam", "url": "levels/Sam/Lava%20Maze.json" }]
}
```

| Field   | Type   | Meaning                                                                           |
| ------- | ------ | --------------------------------------------------------------------------------- |
| `name`  | string | The name of the level                                                             |
| `maker` | string | The GitHub username of its maker                                                  |
| `url`   | string | Where the level is, relative to the URL of the index, and already percent-encoded |

- Without levels, `levels` is an empty list.
- `maker` and `name` together identify a level. A renamed level is a new level.
- Clients take the address of a level from `url`, and don't put it together themselves.
- A level from an index that was loaded earlier may be gone. GitHub Pages then answers with 404.
- GitHub Pages allows requests from any origin, and lets clients cache a file for 10 minutes. So a change can take that much longer to show up.

**What `v1` promises:** these fields keep their name, type and meaning. New fields may be added, and clients ignore the ones they don't know. Any other change gets a new version next to `v1`, which stays online and up to date.

[Spec 0003](0003-level-info.md#contract) adds an info file for each level, and the fields `infoUrl` and `sha256` in the index.

### Page URL

| Parameter | Meaning                                                          |
| --------- | ---------------------------------------------------------------- |
| `q`       | The search text                                                  |
| `maker`   | Show only the levels of this maker. Has to match the whole name. |

Both ignore capitals, and can be combined. An empty parameter counts as absent.

The search text is split into words at spaces. A level matches if every word is somewhere in its name or its maker, so `sam lava` finds _Lava Maze_ by Sam.

### Commands

- `notch run build` writes the page and the endpoint into `dist/`. It prints each level that is left out, with its errors. It fails if `level/` can't be read, but not because of a bad level.
- `notch run dev` serves the same page and endpoint. A changed level shows up after reloading the page.

## UI

One page, in English, for phones from 320 pixels wide up to desktops. It follows the light or dark theme of the system, and can be used with only a keyboard.

From top to bottom:

- The title **FBWG levels**, and one sentence that says what the levels are for, with a link to the mod.
- A search box with the label **Search by name or maker**.
- The number of levels shown, such as **12 levels** or **1 level**. Screen readers announce it when it changes.
- The list. Each level shows its name, its maker as a link, **Download** and **Copy JSON**.
- A footer with a link to the repository, the license of the levels (CC BY 4.0), and that this is a fan project without a connection to the makers of the games.

| State         | What it shows                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| Filled        | All levels that match                                                                                  |
| No levels yet | **There are no levels yet.** and a link to how to submit one. No search box or count                   |
| No matches    | **No levels found.** and a link **Show all levels**                                                    |
| One maker     | The heading **Levels by Sam** above the list, and a link **Show all levels**. Searching stays possible |

There is no loading or error state for the list, because it is part of the page.

Flows:

- **Searching** filters on every key press, and keeps `q` in the URL up to date without adding to the browser's history.
- **Clicking a maker** opens the page with only `maker`, so the search is cleared and the back button returns to it.
- **Download** saves the level as `<name>.json`.
- **Copy JSON** loads the level and puts its text on the clipboard. The button says **Copied** for 2 seconds. If loading or copying fails, **Couldn't copy. Download the level instead.** appears below the buttons.

Without JavaScript, the whole list and the downloads still work. The search box and the copy buttons are hidden.

The look is free to choose while building, without images, fonts or other files from the games.

## Decisions

- **The list is put into the page when it is built.** The alternatives were a page that loads the index, which needs loading and error states and shows nothing without JavaScript, and a framework such as Astro, which is a lot of machinery for one page. The cost is that the page grows with every level. Up to about 1,000 levels that is fine without splitting the list.
- **An index plus a file per level**, instead of one file with everything. A level can be 1 MB, so one file would become slow to load.
- **The version is in the URL.** Players update the mod by hand, so old versions keep asking for the same URL.
- **URLs in the index are relative**, so the endpoint also works locally and on a fork.
- **A bad level is left out instead of stopping the build**, so that it can't keep other levels offline. Two levels of one maker that differ only in capitals are both left out, because both have the error.
- **The build validates again**, although pull requests are checked. Rules can change, and a maintainer can merge despite a red check.
- **Names and makers are escaped in the page and encoded in URLs.** The rules for names don't cover the folder of the maker, which only the check on pull requests compares with a username.
- **"Maker", not "creator"**, as in the rest of the repository.
- **Submissions open with this feature.** The README said to wait for the site, so it stops saying that levels can't be submitted yet.

Choices made while planning and building, where the spec left room:

- **A missing `level/` can't be read**, so the build fails. `validate` still accepts it.
- **Sorting compares character by character**, so _Level 10_ comes before _Level 2_. Makers that differ only in capitals are in a fixed order.
- **The text is split at any whitespace**, not only at spaces. A word has to be within the name or within the maker, not partly in both.
- **`q` holds the text as it was typed**, and is removed if that is only whitespace. Typing keeps `maker`.
- **The heading spells the maker as in the list**, or as in the URL if that maker has no levels.
- **One link Show all levels** serves both a maker and a search without matches. It loads the page without parameters, so the back button returns to the search.
- **With a search without matches, the count says 0 levels.**
- **Without JavaScript, `q` and `maker` do nothing.** The page is a static file, so it always holds the whole list.
- **The copied text has no byte order mark**, because it is the text of the level, not its bytes.
- **Only the build prints the levels that are left out.** The dev server leaves them out silently, and `notch run validate` tells why.
- **The copy error is below the buttons**, not next to them, because it doesn't fit beside them on a phone.
- **Only the last click on a copy button decides what it shows**, so an older request that fails late can't replace **Copied**. The 2 seconds start again when the second copy succeeds.
- **`__VITE_` in a name is written as `&#95;_VITE_` in the page**, because Vite replaces its own markers even after the last HTML hook, which would make the build fail. Browsers show the same name.

## Acceptance criteria

Endpoint:

- [x] Without levels, the build succeeds and the index is `{ "levels": [] }`.
- [x] With levels of two makers, the index lists each with its `name`, `maker` and `url`, sorted by name and then by maker, ignoring capitals.
- [x] Two makers can each have a level with the same name. Both are in the index, with different URLs.
- [x] Every `url`, resolved against the URL of the index, gives a file that is byte for byte the submitted one, also with a space in the name.
- [x] A level with only warnings is published.
- [x] A level with an error is in neither the index, the level files nor the page. The build succeeds, and prints its path and errors.
- [x] `level/LICENSE` is not published as a level.
- [x] If `level/` can't be read, the build fails.
- [x] Building again after adding or deleting a level gives the new list, without leftover files.
- [x] `notch run dev` serves the page, the index and the level files, and shows a new level after a reload.

Page:

- [x] It shows every published level with its name and maker, in the same order as the index.
- [x] `lava`, `LAVA` and `sam lava` each find _Lava Maze_ by Sam. `lava alex` doesn't.
- [x] Spaces around the search text make no difference, and only spaces show all levels.
- [x] Opening `?q=lava`, `?maker=sam` or both shows the filtered list right away, with the search box filled in.
- [x] `?maker=Sa` doesn't show the levels of Sam.
- [x] Typing updates `q` in the URL, and the back button doesn't go through each key press.
- [x] Clicking a maker shows only their levels and the heading. The back button returns to the earlier search.
- [x] A search or maker without levels shows **No levels found.**, and **Show all levels** leads back to the whole list.
- [x] Without levels, the page shows **There are no levels yet.** and a link to how to submit one.
- [x] The count is right for 0, 1 and 2 levels shown.
- [x] **Download** saves `<name>.json`, byte for byte the submitted level.
- [x] **Copy JSON** puts the text of the level on the clipboard and says **Copied**. If the request or the clipboard fails, the message appears.
- [x] A maker's folder with HTML in its name shows up as plain text.
- [x] Without JavaScript, all levels are listed and can be downloaded.
- [x] At 320 pixels wide nothing overflows, also with a name of 64 characters. Both themes are readable.
- [x] Everything can be reached and used with the keyboard.

Online:

- [ ] After a push to `develop`, the page and the endpoint work on GitHub Pages, and a script on another origin can load the index and a level.
- [x] The README explains how to submit a level, and no longer says that it isn't possible yet.
