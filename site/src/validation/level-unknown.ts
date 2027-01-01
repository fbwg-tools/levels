import type { JsonObject } from './level-map.ts';
import { isFlipped } from './level-tilesets.ts';
import type { LevelTilesets, TilesetName } from './level-tilesets.ts';
import { quote } from './problem.ts';

/** Equal values in a list. */
export interface Group {
    readonly value: unknown;
    readonly count: number;
    readonly firstIndex: number;
}

/** Groups equal values, in the order in which they first appear. Leaves out those that are fine. */
export function groupUnknown(values: readonly unknown[], isFine: (value: unknown) => boolean): Group[] {
    const groups = new Map<unknown, { value: unknown; count: number; firstIndex: number }>();

    values.forEach((value, index) => {
        if (isFine(value)) return;

        // Lists and objects are only equal to themselves, but look the same in a message
        const key = typeof value === 'number' ? value : quote(value);
        const group = groups.get(key);
        if (group === undefined) {
            groups.set(key, { value, count: 1, firstIndex: index });
        } else {
            group.count++;
        }
    });

    return [...groups.values()];
}

/** Says why an id is unknown in a layer that takes ids of `expected`, and what to do. */
export function explainUnknownId(gid: unknown, tilesets: LevelTilesets, expected: readonly TilesetName[]): string {
    if (isFlipped(gid)) {
        return "An id this high comes from flipping or rotating it in Tiled, which the games can't read. Undo the flip, or place it again.";
    }

    const missing = expected.filter((name) => !tilesets.has(name)).map((name) => `\`${name}\``);
    const missingHint = missing.length === 0 ? '' : ` The level has no usable tileset ${missing.join(' or ')}.`;
    const resolved = tilesets.resolve(gid);
    if (resolved === undefined) return `It belongs to no tileset.${missingHint}`;

    const { tileset } = resolved;
    if (expected.some((name) => name === tileset)) return `The tileset ${quote(tileset)} has nothing with that id.`;

    const owner = tileset === undefined ? 'a tileset without a `source`' : `the tileset ${quote(tileset)}`;
    const names = expected.map((name) => `\`${name}\``).join(' and ');

    return `It belongs to ${owner}, but this layer only takes ids of ${names}.${missingHint}`;
}

/** Says where the first of `count` things is, as a sentence. */
export function locateFirst(count: number, place: string): string {
    return `${count === 1 ? 'It is' : 'The first is'} ${place}.`;
}

/** Says which object it is, by the ID that Tiled shows if it has one. */
export function describeObject(objects: readonly JsonObject[], index: number): string {
    const id = objects[index]?.id;
    if (typeof id === 'number') return `the object with ID ${quote(id)}`;

    return `the object at position ${index} in the list, counting from 0`;
}

/** Gives a count with its noun, such as `1 tile` or `2 tiles`. */
export function countOf(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
