import { isWholeNumber } from './level-map.ts';
import type { JsonObject } from './level-map.ts';

/** From here on, the bits of an id say how Tiled flipped or rotated it. */
const FIRST_FLIPPED_GID = 2 ** 29;

export type TilesetName = 'Ground.json' | 'Chars.json' | 'Objects.json' | 'LargeObjects.json';

/** The local ids that at least one of the games knows. */
const KNOWN_LOCAL_IDS: Readonly<Record<TilesetName, ReadonlySet<number>>> = {
    'Ground.json': new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]),
    'Chars.json': new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    'Objects.json': new Set([0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15]),
    'LargeObjects.json': new Set([0, 1, 2]),
};

interface Tileset {
    readonly firstgid: number;
    /** The file name in `source`, if it has one. */
    readonly name: string | undefined;
}

export interface ResolvedId {
    readonly tileset: string | undefined;
    readonly localId: number;
}

/** The tilesets of a level, which give its ids their meaning. */
export class LevelTilesets {
    /** From the lowest `firstgid` to the highest. */
    readonly #tilesets: readonly Tileset[];

    /** Leaves out tilesets without a usable `firstgid`. */
    constructor(tilesets: readonly JsonObject[]) {
        this.#tilesets = tilesets
            .flatMap(({ firstgid, source }) =>
                isWholeNumber(firstgid, 1) ? [{ firstgid, name: readFileName(source) }] : [],
            )
            .sort((a, b) => a.firstgid - b.firstgid);
    }

    /** Whether the level has a tileset with this file name and a usable `firstgid`. */
    has(name: TilesetName): boolean {
        return this.#tilesets.some((tileset) => tileset.name === name);
    }

    /** Reads an id through the tileset that it belongs to. A flipped id belongs to none. */
    resolve(gid: unknown): ResolvedId | undefined {
        if (!isWholeNumber(gid, 1) || isFlipped(gid)) return undefined;

        // A binary search, because a hostile file can hold very many tilesets and ids
        let start = 0;
        let end = this.#tilesets.length;
        while (start < end) {
            const middle = Math.floor((start + end) / 2);
            if ((this.#tilesets[middle]?.firstgid ?? Infinity) <= gid) {
                start = middle + 1;
            } else {
                end = middle;
            }
        }

        const tileset = this.#tilesets[start - 1];
        if (tileset === undefined) return undefined;

        return { tileset: tileset.name, localId: gid - tileset.firstgid };
    }

    /** Gives the local id if the id belongs to the tileset, known or not. */
    localIdIn(name: TilesetName, gid: unknown): number | undefined {
        const resolved = this.resolve(gid);

        return resolved?.tileset === name ? resolved.localId : undefined;
    }

    /** Whether a game knows the id, and it belongs to one of the tilesets. */
    isKnown(gid: unknown, names: readonly TilesetName[]): boolean {
        const resolved = this.resolve(gid);
        if (resolved === undefined) return false;

        return names.some((name) => name === resolved.tileset && KNOWN_LOCAL_IDS[name].has(resolved.localId));
    }
}

/** Whether an id comes from flipping or rotating something in Tiled. */
export function isFlipped(gid: unknown): boolean {
    return isWholeNumber(gid, FIRST_FLIPPED_GID);
}

/** Gives the part of a tileset's `source` that the games look at. */
export function readFileName(source: unknown): string | undefined {
    if (typeof source !== 'string') return undefined;

    return source.slice(Math.max(source.lastIndexOf('/'), source.lastIndexOf('\\')) + 1);
}
