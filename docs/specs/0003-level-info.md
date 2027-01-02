# 0003. Level info

- **Status:** Implemented
- **Date:** 2027-01-02

## Problem

Makers improve levels that are already published, but nothing tells a client that a level changed. The index only has its name, maker and address, which stay the same. A mod that has a copy of a level can only find out by downloading all of it again, up to 1 MB, each time it wants to know.

## Behaviour

The endpoint publishes the SHA-256 of every level in two places: in a small **info file** per level, and in the index.

**Checking one level.** Alex has a copy of _Lava Maze_ in the mod, and Sam has changed the level since. Before starting it, the mod requests only the info file of _Lava Maze_. The hash differs from that of Alex's copy, so the mod downloads the level again. Had it been the same, the mod would have used the copy.

**Checking all levels.** The mod loads the index anyway when the level browser opens. It can compare the hash of every level it has a copy of, without another request.

**A level that is gone.** Sam deletes or renames _Lava Maze_. Its info file is gone too, so the request gives a 404. That says that the level is no longer published, not that there is an update.

## Out of scope

- Keeping copies, comparing hashes and showing updates. Those are features of the mod, which doesn't keep levels yet.
- Anything else about a level, such as a title, a date or its size. The info file is the place for it later.
- Older versions of a level, and what changed between them.
- Proving who made a level. The hash comes from the same site as the level, so it detects changes, not tampering.
- Showing the hash on the page.

## Contract

This extends the [endpoint](0002-level-browser.md#endpoint), within `v1`. Everything promised there stays as it is, and the promise now covers the additions below too.

| File                              | Holds                     |
| --------------------------------- | ------------------------- |
| `api/v1/info/<maker>/<name>.json` | the **info** of one level |

The info file:

```json
{ "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" }
```

An entry in the index gets two new fields:

```json
{
    "name": "Lava Maze",
    "maker": "Sam",
    "url": "levels/Sam/Lava%20Maze.json",
    "infoUrl": "info/Sam/Lava%20Maze.json",
    "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
}
```

| Field     | In             | Type   | Meaning                                                                                     |
| --------- | -------------- | ------ | ------------------------------------------------------------------------------------------- |
| `sha256`  | info and index | string | The SHA-256 of the level file, over its exact bytes, as 64 lowercase hexadecimal characters |
| `infoUrl` | index          | string | Where the info file is, relative to the URL of the index, and already percent-encoded       |

- Every published level has an info file, and a level that isn't published has none.
- Both places always give the same hash within one deployment.
- Any change to the bytes changes the hash, so reformatting a level counts as an update.
- New fields may be added to the info file, and clients ignore the ones they don't know.
- Clients take the address of an info file from `infoUrl`, and don't put it together themselves.
- Clients compare with the hash of the bytes they downloaded, before parsing or converting them. They don't store the published hash as that of their copy: GitHub Pages lets clients cache each file for 10 minutes, so for that long a new hash can come with an old level. A client that did store it would never notice the update.

`notch run dev` serves the info files and the new fields too, and gives the new hash as soon as a level changes.

## Decisions

- **Both an info file and a field in the index.** The mod checks one level at a time, for which the index is needlessly large and keeps growing. The index is loaded for the list anyway, and there the hash costs about 80 bytes per level and saves a request for each of them. The cost is that `v1` promises the same hash in two places.
- **A hash of the bytes, not of the meaning of the level.** Anyone can compute it with standard tools, and it needs no rules about formatting. The cost is an update now and then that changes nothing in the game.
- **SHA-256**, because both Node and browsers have it built in.
- **A separate folder `info/`**, instead of `<name>.info.json` next to the level, which could clash with a level called `<name>.info`.
- **The index links to the info files**, as it does to the levels, so that addresses stay out of the mod.
- **Nothing new for levels that are gone.** A 404 already says it, as it does for the levels themselves.

Choices made while planning, where the spec left room:

- **The build hashes the same bytes that it publishes.** It reads each level once for the copy, the info file and the index, so the three always fit together, even if a file changes during the build.
- **The dev server hashes again for every request.** It has no deployments, so if a level changes between two requests, the index and the info file can differ until the index is loaded again.

## Acceptance criteria

- [x] With levels of two makers, every index entry has `name`, `maker`, `url`, `infoUrl` and `sha256`. The first three are the same as before this feature.
- [x] Every `infoUrl`, resolved against the URL of the index, gives JSON with a `sha256`, also with a space in the name.
- [x] For every level, the `sha256` in the index and in the info file both equal the SHA-256 of the file that `url` gives, computed independently, and are 64 lowercase hexadecimal characters.
- [x] A level with a byte order mark, Windows line endings or characters outside ASCII gets the hash of its exact bytes.
- [x] Changing only whitespace in a level and building again changes its hash, and no other.
- [x] Building twice without changes gives the same hashes.
- [x] Two makers can each have a level with the same name. Each has its own info file.
- [x] A level with an error has no info file, and neither has `level/LICENSE`.
- [x] Building again after deleting a level leaves no info file behind for it.
- [x] Without levels, the build succeeds and the index is still `{ "levels": [] }`.
- [x] `notch run dev` serves the info files and the new index fields. After a level changes, the next request gives its new hash. The info file of an unknown level gives a 404.
- [x] The README shows the new fields and the info file, and the endpoint section of spec 0002 links here.

Online:

- [ ] After a push to `develop`, a script on another origin can load an info file from GitHub Pages, and its hash matches the level.
