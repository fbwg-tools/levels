<!-- markdownlint-disable ul-indent -- Prettier indents nested lists by 4 -->

# Plan: Level info

- **Spec:** [0003](../specs/0003-level-info.md)
- **Branch:** `feat/level-info`
- **Status:** In progress

## Tree

```text
core ─┬─► A. Endpoint ──────┐
      └─► B. Documentation ─┴─► integration
```

The code is one task on purpose. The build and the dev server share `write-endpoint.ts` and one test file, so splitting them would only make two agents wait for each other.

## Core contract

- **Files:** `site/src/publishing/published-level.ts`

Only additions. `PublishedLevel` stays as it is, so `read-levels.ts`, `render-levels.ts` and everything in `page/` don't change, and the page can't show a hash.

```ts
/** What the info file of a level holds. */
export interface LevelInfo {
    /** The SHA-256 of the exact bytes of the level file, as 64 lowercase hexadecimal characters. */
    readonly sha256: string;
}

/** A level as it is in the index. */
export interface IndexEntry extends PublishedLevel, LevelInfo {
    /** Relative to the URL of the index, and percent-encoded. */
    readonly infoUrl: string;
}

/** Gives the URL of an info file for the index, such as `info/Sam/Lava%20Maze.json`. */
export function createInfoUrl(maker: string, name: string): string;
```

`createInfoUrl` is finished here, and encodes like `createLevelUrl`. Hashing doesn't belong in this file, because the tests of the page import it in jsdom.

- **Verify:** `notch run lint test`. No existing test changes.
- [x] Done

## Tasks

### A. The build and the dev server publish the hash of every level

- **Needs:** core
- **Owns:** `site/src/publishing/write-endpoint.ts`, `site/src/publishing/levels-plugin.ts`, `site/src/publishing/levels-plugin.test.ts`
- **Brief:**
    - Hash with `node:crypto`, over the bytes as they were read. Never decode them to text first.
    - `write-endpoint.ts`:
        - Make one function that gives the `LevelInfo` for the bytes of a level. The index and the info files both use it.
        - `renderIndex` takes `IndexEntry` objects instead of sources. Each has `name`, `maker`, `url`, `infoUrl` and `sha256`, in that order, and never the path of the source.
        - Add the path of an info file, next to `getLevelPath`: its URL without the encoding.
        - `writeEndpoint` reads each level once, and uses those same bytes for the copy, the info file and the index entry. So write the bytes instead of using `copyFile`, and write the index last. Go through the levels one by one, and keep only their entries in memory, not their bytes.
    - `levels-plugin.ts`, in `readEndpointFile`:
        - The index reads and hashes every published level.
        - An info file reads and hashes only its own level. It is looked up among the published levels, so an unknown or rejected level gives a 404 like now.
        - Requests for the page or a level don't hash anything. Nothing is cached between requests.
    - Tests, in the existing file and style, with Vite's own `build` and `createServer`. Some existing tests compare the whole index or the list of files, so extend those. Compute the expected hashes in the test with `crypto.subtle`, not with the function under test. Cover:
        - every index entry has the five fields, and the first three are as before;
        - for every level, the hash in the index, the one behind `infoUrl` and that of the file behind `url` are equal and match `^[0-9a-f]{64}$`, with a space in a name, and with two makers who have a level with the same name and different content;
        - a level with a byte order mark, Windows line endings and characters outside ASCII;
        - building twice gives the same index, and then changing only whitespace in one level changes only its hash;
        - a level with an error and `level/LICENSE` have no info file, and a deleted level leaves none behind;
        - without levels, the index is `{ "levels": [] }` and there is no info file;
        - a maker with HTML in their name has an info file at the address in `infoUrl`;
        - the dev server serves an info file as JSON, gives the new hash in both places after a level changes, and a 404 after it is deleted. Add `/api/v1/info`, and the info paths of a missing level, of a broken level and of `LICENSE`, to the list of paths that give a 404.
- **Verify:** `npx vitest run --config site/vite.config.ts publishing && notch run lint build`
- [ ] Done

### B. The documentation describes the hash and the info file

- **Needs:** core
- **Owns:** `README.md`, `ARCHITECTURE.md`, `docs/specs/0002-level-browser.md`
- **Brief:**
    - `README.md`, under **Load levels from a program**: show an index entry with all five fields, and an info file. Say in a few sentences what `infoUrl` and `sha256` are for, and that a program compares with the hash of the bytes it downloaded, not with a hash it stored from the index. Link to the [contract](../specs/0003-level-info.md#contract) for the details.
    - `docs/specs/0002-level-browser.md`, section **Endpoint**: add one sentence that links to spec 0003 for the info files and the two fields it adds. Change nothing else there, since it records what that feature promised.
    - `ARCHITECTURE.md`: mention the info files and hashes at `published-level.ts`, at `write-endpoint.ts`, and in the step of the build flow that writes `api/v1/`. In the hazard about the promise to the mod, link to the contract of spec 0003 too. Leave the **Verified against** line to the integration.
- **Verify:** `notch run lint`
- [ ] Done

## Integration

- **Wires:** nothing in the code, because `createLevelsPlugins` is already in `vite.config.ts`. Check `ARCHITECTURE.md` against the code of A, and update its **Verified against** line.
- **Verify:** `notch run --force lint build test validate`, and then:
    - **Build criteria:** the tests of A. Also check a real build with other tools than the code uses. Add temporary levels of two makers to `level/`, one with a space in its name and one name that both makers use, and run `notch run build`. With Python's `json`, `urllib.parse` and `hashlib`, resolve each `url` and `infoUrl` in `dist/api/v1/levels.json`, and compare the three hashes. Count the files in `dist/api/v1/info/`, which has to equal the number of entries. Remove the temporary levels, build again, and check that their info files are gone and `git status` shows nothing in `level/`.
    - **Dev criterion:** run `notch run dev` with a temporary level. Request the index and its info file with `curl`, change a space in the level, and request both again: both give the new hash, equal to `sha256sum` of the file. Request the info file of an unknown level, which gives a 404. Remove the temporary level.
    - **Documentation criterion:** read the README example next to the real output of the build, and follow the link in spec 0002.
    - **Online criterion:** only possible after the merge. Once the deployment is done, load an info file and its level with `fetch` from a page on another origin, and compare the hashes. Leave this criterion unticked until then, and say so in the pull request.
- [ ] Done

## Deviations
