# FBWG levels

Custom levels for _Fireboy & Watergirl: Elements_ and _Fireboy & Watergirl: Fairy Tales_, made by players. You can play them with the [FBWG mod](https://github.com/fbwg-tools/mod).

**[Find a level on the site](https://fbwg-tools.github.io/levels/)**, where you can search by name or maker.

This is a fan project. It is not connected to the makers of the games.

## Submit a level

1. Make a level, for example with [FBWG-Editor](https://github.com/twboom/FBWG-Editor). See the [level format](https://github.com/fbwg-tools/docs/blob/develop/content/level-format.md).
2. Fork this repository, and add the level as `level/<your GitHub username>/<level name>.json`.
3. Open a pull request into `develop`. A check comments on whether the level is valid, and approves it if so.
4. Once a maintainer has merged it, the level appears on the site within minutes.

## Load levels from a program

The site also has the levels as static JSON files, which the mod will use too. The index is at <https://fbwg-tools.github.io/levels/api/v1/levels.json>:

```json
{
    "levels": [
        {
            "name": "Lava Maze",
            "maker": "Sam",
            "url": "levels/Sam/Lava%20Maze.json",
            "infoUrl": "info/Sam/Lava%20Maze.json",
            "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
        }
    ]
}
```

`url` is where the level itself is, relative to the URL of the index. The [spec](docs/specs/0002-level-browser.md#endpoint) says what you can rely on.

`infoUrl` is where the info file of the level is, also relative to the URL of the index. It has the same `sha256`, so you can check one level without loading the whole index:

```json
{ "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" }
```

`sha256` is the SHA-256 of the exact bytes of the level file, and tells you whether a level changed since you downloaded it. Compare it with the hash of the bytes you downloaded, not with a hash you stored from the index, because a cached level can be older than the index. The [contract](docs/specs/0003-level-info.md#contract) has the details.

## Development

You need Node 26 or later and `make`.

```sh
make dev-setup    # install notch, the dependencies and the git hooks
notch run dev     # run the site locally with live reload
```

`notch workspace` and `notch project` list the rest.

The check on pull requests approves valid levels as `github-actions[bot]`. For that, a maintainer has to turn on **Allow GitHub Actions to create and approve pull requests** in the settings of the repository, under Actions > General. If it can't be changed there, turn it on for the organisation first. While it is off, the check on every pull request with only valid levels fails.

## License

Code is licensed under [MIT](LICENSE). Levels are licensed under [CC BY 4.0](level/LICENSE): their makers keep the rights, and agree to that license by submitting them. Credit the maker when you share a level.
