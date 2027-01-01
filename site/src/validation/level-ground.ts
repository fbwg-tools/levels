import { isWholeNumber } from './level-map.ts';
import type { JsonObject, LevelMap } from './level-map.ts';
import type { LevelTilesets } from './level-tilesets.ts';
import { countOf, explainUnknownId, groupUnknown, locateFirst } from './level-unknown.ts';
import { createProblem, quote } from './problem.ts';
import type { Problem } from './problem.ts';

const MIN_POOL_WIDTH = 3;

/** The local ids in `Ground.json` that form pools. */
const LIQUIDS: ReadonlyMap<number | undefined, string> = new Map([
    [5, 'water'],
    [6, 'lava'],
    [7, 'goo'],
    [14, 'frozen water'],
]);

/** Checks the size of the map, and the tiles of `Ground` if that layer can be read. */
export function checkGround(
    { width, height }: LevelMap,
    ground: JsonObject | undefined,
    tilesets: LevelTilesets,
): Problem[] {
    const problems = [...checkMapSide('width', width), ...checkMapSide('height', height)];
    if (ground === undefined) return problems;

    const { data } = ground;
    if (!Array.isArray(data)) {
        problems.push(
            createProblem(
                'ground-encoding',
                'The `data` of the layer `Ground` is not a plain list of numbers. In the map properties in Tiled, set the tile layer format to CSV and turn off Infinite.',
            ),
        );
        return problems;
    }

    const tiles: readonly unknown[] = data;
    const hasMapSize = isWholeNumber(width, 1) && isWholeNumber(height, 1);
    const hasRightLength = hasMapSize && tiles.length === width * height;

    if (hasMapSize && !hasRightLength) {
        problems.push(
            createProblem(
                'ground-size',
                `The \`data\` of the layer \`Ground\` holds ${countOf(tiles.length, 'number')}, but a map of ${quote(width)} by ${quote(height)} tiles needs ${width * height}.`,
            ),
        );
    }

    const describeTile = (index: number): string =>
        hasRightLength ? describePosition(index, width) : `at position ${index} in \`data\`, counting from 0`;

    const wrongIndex = tiles.findIndex((tile) => !isWholeNumber(tile, 0));
    if (wrongIndex >= 0) {
        const count = tiles.filter((tile) => !isWholeNumber(tile, 0)).length;
        problems.push(
            createProblem(
                'ground-size',
                `The layer \`Ground\` has ${countOf(count, 'tile')} that ${count === 1 ? 'is' : 'are'} not a whole number of 0 or more, such as ${quote(tiles[wrongIndex])}. ${locateFirst(count, describeTile(wrongIndex))}`,
            ),
        );
    }

    return [
        ...problems,
        ...checkTileIds(tiles, tilesets, describeTile),
        ...(hasRightLength && wrongIndex < 0 ? checkPools(tiles, width, tilesets) : []),
    ];
}

function checkMapSide(name: 'width' | 'height', value: unknown): Problem[] {
    if (isWholeNumber(value, 1)) return [];

    return [
        createProblem(
            'ground-size',
            `The \`${name}\` of the map is ${quote(value)}, but it has to be a whole number of 1 or more.`,
        ),
    ];
}

function checkTileIds(
    tiles: readonly unknown[],
    tilesets: LevelTilesets,
    describeTile: (index: number) => string,
): Problem[] {
    // Zero is empty, and what isn't an id at all is already a problem with the size
    const isFine = (tile: unknown): boolean => !isWholeNumber(tile, 1) || tilesets.isKnown(tile, ['Ground.json']);

    return groupUnknown(tiles, isFine).map(({ value, count, firstIndex }) =>
        createProblem(
            'unknown-id',
            `The layer \`Ground\` has ${countOf(count, 'tile')} with the unknown id ${quote(value)}. ${locateFirst(count, describeTile(firstIndex))} ${explainUnknownId(value, tilesets, ['Ground.json'])}`,
        ),
    );
}

/** Finds the horizontal runs of one liquid that are too short. */
function checkPools(tiles: readonly unknown[], width: number, tilesets: LevelTilesets): Problem[] {
    const problems: Problem[] = [];
    let start = 0;
    let liquid: string | undefined;

    for (let index = 0; index <= tiles.length; index++) {
        const next = LIQUIDS.get(tilesets.localIdIn('Ground.json', tiles[index]));
        if (next === liquid && index % width !== 0) continue;

        const poolWidth = index - start;
        if (liquid !== undefined && poolWidth < MIN_POOL_WIDTH) {
            problems.push(
                createProblem(
                    'narrow-pool',
                    `The pool of ${liquid} that starts ${describePosition(start, width)}, is only ${countOf(poolWidth, 'tile')} wide. Make it at least ${MIN_POOL_WIDTH} tiles wide.`,
                ),
            );
        }

        start = index;
        liquid = next;
    }

    return problems;
}

function describePosition(index: number, width: number): string {
    return `at column ${index % width}, row ${Math.floor(index / width)}, counting from 0`;
}
