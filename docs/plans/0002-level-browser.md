<!-- markdownlint-disable ul-indent -- Prettier indents nested lists by 4 -->

# Plan: Level browser and endpoint

- **Spec:** [0002](../specs/0002-level-browser.md)
- **Branch:** `feat/level-browser`
- **Status:** In progress

## Tree

```text
core ─┬─► A. Endpoint and build ─┐
      ├─► B. Search ─────────────┼─► integration
      ├─► C. Copy JSON ──────────┤
      └─► D. Look ───────────────┘
```

Code that runs in Node while building is in `site/src/publishing/`. Code that runs in the browser is in `site/src/page/`.

## Core contract

The HTML of the list is part of the core and is finished there, not stubbed: A puts it in the page, B and C work on it, and D styles it.

**Files:**

- `package.json`, `package-lock.json`: add `jsdom` 31.3.0 as an exact dev dependency. Only the tests of the markup, B and C use it, through `// @vitest-environment jsdom` at the top of the file.
- `site/src/validation/check-file.ts`: export `parseLevelPath` and `LevelLocation`. Nothing else changes.
- `site/src/validation/check-level-folder.ts`: moved out of `cli.ts`, without a change in behaviour:
    - `checkLevelFolder(root: string): Promise<FileReport[]>`, now `checkLevels`, with its helpers `listPaths`, `listFolder` and `openFile`. Like now, a missing `level/` gives an empty list.
    - `renderFileReport(report: FileReport): string`: the quoted path, and then a line per problem.
- `site/src/validation/cli.ts`: uses those. `cli.test.ts` doesn't change and has to pass.
- `site/src/publishing/published-level.ts`:

    ```ts
    /** Where the endpoint is, relative to the page. */
    export const API_FOLDER = 'api/v1';

    export interface PublishedLevel {
        readonly name: string;
        readonly maker: string;
        /** Relative to the URL of the index, and percent-encoded. */
        readonly url: string;
    }

    /** `levels/Sam/Lava%20Maze.json` */
    export function createLevelUrl(maker: string, name: string): string;
    ```

- `site/src/publishing/render-levels.ts` and `render-levels.test.ts`:

    ```ts
    /** The comment in index.html that the list replaces. */
    export const LEVELS_PLACEHOLDER = '<!-- levels -->';

    /** Renders the content of `<main>`. The levels have to be sorted already. */
    export function renderLevels(levels: readonly PublishedLevel[]): string;
    ```

- `site/index.html`: the title, the sentence with a link to the [mod](https://github.com/fbwg-tools/mod), `<main><!-- levels --></main>`, and the footer with the links to the repository and to [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and the disclaimer. Its head has `<meta name="color-scheme" content="light dark" />`, the stylesheet `/src/page/style.css` and the module `/src/page/main.ts`.
- `site/src/page/main.ts`: calls `setUpSearch()` and `setUpCopyButtons()`.
- Stubs that do nothing: `site/src/page/search.ts` with `setUpSearch(): void`, and `site/src/page/copy-level.ts` with `setUpCopyButtons(): void`. Both work on the global `document`.
- An empty `site/src/page/style.css`.

**Markup** from `renderLevels`, with whitespace left free:

```html
<div id="search" role="search" hidden>
    <label for="search-text">Search by name or maker</label>
    <input id="search-text" type="search" autocomplete="off" />
</div>
<h2 id="maker-heading" hidden></h2>
<p id="count" role="status">1 level</p>
<p id="no-matches" hidden>No levels found.</p>
<p id="show-all" hidden><a href="./">Show all levels</a></p>
<ul id="levels">
    <li data-name="Lava Maze" data-maker="Sam">
        <span class="level-name" id="level-1">Lava Maze</span>
        <span class="level-maker">by <a href="?maker=Sam">Sam</a></span>
        <a
            class="level-download"
            href="api/v1/levels/Sam/Lava%20Maze.json"
            download="Lava Maze.json"
            aria-describedby="level-1"
            >Download</a
        >
        <button class="level-copy" type="button" aria-describedby="level-1" hidden>Copy JSON</button>
        <span class="level-message" role="status"></span>
    </li>
</ul>
```

Without levels it is only this, so there is no `#levels` for the scripts to find:

```html
<p id="no-levels">
    There are no levels yet. <a href="https://github.com/fbwg-tools/levels#submit-a-level">Submit the first one</a>
</p>
```

- Everything that needs JavaScript starts as `hidden`, and the scripts show it.
- Names and makers go through one function that escapes `&`, `<`, `>`, `"` and `'`, in text and in attributes. In `?maker=` they go through `encodeURIComponent` first.
- There is no `<form>`, so Enter doesn't load the page again. `autocomplete="off"` stops the browser from restoring an old search text that isn't in the URL.

**Tests:** the order and content of the list, the count for 1 and 2 levels, the page without levels, and a maker called `<img src=x onerror=alert(1)>"'&`, parsed with jsdom to show that it is text and that its links decode to the same name.

**Verify:** `notch run lint build test validate`

- [x] Done

## Tasks

### A. The build and the dev server publish every valid level

- **Needs:** core
- **Owns:** `site/src/publishing/read-levels.ts`, `site/src/publishing/write-endpoint.ts`, `site/src/publishing/levels-plugin.ts`, `site/src/publishing/levels-plugin.test.ts`, `site/vite.config.ts`
- **Brief:**
    - `read-levels.ts` turns the reports of `checkLevelFolder(root)` into the published levels and the reports with errors. A level is published if `hasErrors` is false. Name and maker come from `parseLevelPath`. Keep the path of the source file next to each level, but never in the index.
    - `checkLevelFolder` accepts a missing `level/`, but here that has to throw, so read the folder first.
    - Sort by name, then maker, both in lower case and compared character by character, not with `localeCompare`. Break a tie on the exact maker, so the order is always the same.
    - `write-endpoint.ts` writes `api/v1/levels.json` and copies each level file as it is, so it stays byte for byte the same. Folder and file names on disk are the real ones. Only URLs are encoded.
    - `levels-plugin.ts` exports `createLevelsPlugins(root: string): Plugin[]`, where `root` is the folder that holds `level/`:
        - **Page:** `transformIndexHtml` with `order: 'post'`, so Vite never reads names as HTML, assets or `%ENV%`. Replace the placeholder with a function as replacement, because `$&` in a name is special in a string. Throw if the placeholder is missing.
        - **Build** (`apply: 'build'`): read the levels in `buildStart`, and print each bad level once with `renderFileReport`, with only its errors. Write the endpoint in `writeBundle`, after Vite has emptied `dist/`. Don't use `emitFile`, which has its own rules for names.
        - **Dev** (`apply: 'serve'`): middleware on `/api/v1` that reads the levels again on every request. Ignore the query, and compare decoded paths. Answer JSON, 404 for anything unknown or that can't be decoded, and pass other errors to `next`. The page reads the levels again on every load too. Don't read them when the server starts, because Vitest starts one as well.
    - In `vite.config.ts`, add the plugins with the root of the repository.
    - Test with Vite's own `build` and `createServer` on the real `site/` and a temporary root, with `configFile: false`. Use `createMinimalLevel` and `encodeLevel` for levels. Cover every endpoint criterion in the spec, including no levels, warnings only, two names that differ in capitals, a maker with HTML, and a second build after a level is deleted.
- **Verify:** `npx vitest run --config site/vite.config.ts publishing && notch run lint build`
- [x] Done

### B. Searching filters the list and follows the URL

- **Needs:** core
- **Owns:** `site/src/page/search.ts`, `site/src/page/search.test.ts`
- **Brief:**
    - Without `#levels`, do nothing. Otherwise read the levels from the `data-` attributes, show `#search`, fill it from `q`, and filter right away.
    - Split the text at whitespace. A level matches if every word is in its name or in its maker, without regard to capitals. `maker` has to equal the whole name, also without regard to capitals. An empty parameter counts as absent.
    - Filter by setting `hidden` on each `<li>`. Update `#count` (`0 levels`, `1 level`, `2 levels`), but only if the text changes, so screen readers don't repeat it.
    - With a maker, `#maker-heading` says `Levels by Sam`, spelled as in the list, or as in the URL if that maker has no levels. Use `textContent`.
    - `#no-matches` shows without matches. `#show-all` shows with a maker or without matches.
    - On every `input` event, filter first and then call `history.replaceState`, because Safari throws if that is called too often. Keep `maker` and any other parameter. Store the text as typed, but remove `q` if it has only whitespace.
    - Links load the page again, so no `popstate` handler is needed.
    - Test in jsdom, with `renderLevels` for the HTML and `history.replaceState` to set the URL. Cover the page criteria about searching, `?maker=Sa`, both parameters together, and that `history.length` stays the same while typing.
- **Verify:** `npx vitest run --config site/vite.config.ts page/search && notch run lint`
- [x] Done

### C. Copy JSON puts a level on the clipboard

- **Needs:** core
- **Owns:** `site/src/page/copy-level.ts`, `site/src/page/copy-level.test.ts`
- **Brief:**
    - Show every `.level-copy`. A click loads the `href` of `.level-download` in the same `<li>`. A response that isn't `ok` is a failure.
    - Call `navigator.clipboard.write` directly in the click handler, with a `ClipboardItem` whose `text/plain` is a promise of a `Blob`. Safari refuses the clipboard if the request is awaited first.
    - On success the button says **Copied** for 2 seconds, and then **Copy JSON** again. Another click starts the 2 seconds again.
    - On any failure, `.level-message` says **Couldn't copy. Download the level instead.** That includes a browser without `navigator.clipboard` or `ClipboardItem`. A new click clears the message.
    - Test in jsdom with fake timers and a fake `fetch`, `ClipboardItem` and clipboard, because jsdom has none of these. Cover success, a 404, a network failure, a refused clipboard, no clipboard at all, and a second click within 2 seconds.
- **Verify:** `npx vitest run --config site/vite.config.ts page/copy-level && notch run lint`
- [x] Done

### D. The page looks good on every screen and in both themes

- **Needs:** core
- **Owns:** `site/src/page/style.css`
- **Brief:**
    - Style the markup of the core, from 320 pixels wide up to desktops, in a light and a dark theme that follow the system. The look is free. Use system fonts, and no images, fonts or other files from the games.
    - `[hidden]` has to win from any `display` that you set.
    - A name of 64 characters without spaces has to wrap. So does the error message next to a button.
    - Keep a clear focus outline, a contrast of at least 4.5:1 for text, and targets of at least 24 by 24 pixels. The width of the copy button shouldn't jump when it says **Copied**.
    - It has to look right without JavaScript too, when the search box and the copy buttons are hidden.
    - To see it with levels before A is done, write a page outside the repository from `index.html` and `renderLevels` with made-up levels, and remove `hidden` by hand for each state in the spec.
- **Verify:** the `browser` skill: screenshots of every state at 320 and 1280 pixels in both themes, where `document.documentElement.scrollWidth` isn't larger than the window. Then `notch run lint build`.
- [x] Done

## Integration

- **Wires:** nothing in the code, since the core and A already do that. It writes:
    - `README.md`: a heading **Submit a level**, which the page links to, without the text that says it isn't possible yet. Link to the site and mention the endpoint.
    - `ARCHITECTURE.md`: the new folders, the build as a second flow, and that browser code is bundled by Vite.
- **Verify:** `notch run --force lint build test validate`, and then:
    - **Endpoint criteria:** the tests of A. Also build with temporary levels of two makers in `level/`, and compare each `url` in the index with its source using `cmp`. Remove the temporary levels afterwards.
    - **Dev:** run `notch run dev`, request the page, the index and a level, add a level, and request them again.
    - **Page criteria:** the `browser` skill on `dist/`, served over HTTP from a folder called `levels/`, like on GitHub Pages:
        1. Open the page with levels of Sam and Alex. All levels are there, in the order of the index, with the right count.
        2. Type `lava`, `LAVA`, `sam lava`, `lava alex` and only spaces. The list, count and URL follow, and **No levels found.** appears for `lava alex`.
        3. Search, click Sam, and go back. First there is the heading **Levels by Sam**, then the earlier search.
        4. Open `?q=lava`, `?maker=sam`, both together, and `?maker=Sa`. Use **Show all levels**.
        5. Download a level and compare it with `cmp`. Copy one and read the clipboard. Delete its file from the served folder and copy again, which shows the message.
        6. Turn JavaScript off. All levels are listed and can be downloaded, without a search box or copy buttons.
        7. Use only the keyboard for searching, a maker, downloading and copying.
        8. Look at a name of 64 characters and a maker with HTML at 320 pixels, in both themes.
        9. Build without levels. **There are no levels yet.** shows with its link, without a search box or count.
    - **Online criterion:** only possible after the merge. Once the deployment is done, open the page, and load the index and a level with `fetch` from a page on another origin. Leave this criterion unticked until then, and say so in the pull request.
- [x] Done

## Deviations

None change the contract. Where the plan left room:

- **A:** `__VITE_` in a name is written as `&#95;_VITE_` in the page, because Vite replaces its own markers even after a `post` hook, which would make the build fail. Browsers show the same name.
- **C:** Only the last click on a button decides what it shows. The 2 seconds start again when the second copy succeeds, not at the click.
- **D:** The error message is below the buttons at every width, instead of next to them.
