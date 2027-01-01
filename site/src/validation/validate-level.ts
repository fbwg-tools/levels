import { checkGround } from './level-ground.ts';
import { readLayers, readLevelMap } from './level-map.ts';
import type { LevelMap } from './level-map.ts';
import { checkChars, checkObjects } from './level-objects.ts';
import { LevelTilesets, readFileName } from './level-tilesets.ts';
import { createProblem, quote } from './problem.ts';
import type { Problem } from './problem.ts';

/** Finds every problem in the content of a level file. */
export function validateLevel(content: Uint8Array): Problem[] {
    const map = readLevelMap(content);
    if ('code' in map) return [map];

    const tilesets = new LevelTilesets(map.tilesets);
    const hasCharsTileset = tilesets.has('Chars.json');
    const { ground, chars, objects, problems } = readLayers(map);

    return [
        ...problems,
        ...(hasCharsTileset ? [] : [createCharsTilesetProblem(map)]),
        ...checkGround(map, ground, tilesets),
        // Without its tileset, nothing in Chars can be recognised
        ...(chars !== undefined && hasCharsTileset ? checkChars(chars, tilesets) : []),
        ...(objects === undefined ? [] : checkObjects(objects, tilesets)),
    ];
}

function createCharsTilesetProblem({ tilesets }: LevelMap): Problem {
    const unusable = tilesets.find(({ source }) => readFileName(source) === 'Chars.json');

    return createProblem(
        'chars-tileset',
        unusable === undefined
            ? 'The tileset `Chars.json` is missing. Add it to the level under exactly that file name.'
            : `The tileset \`Chars.json\` has the \`firstgid\` ${quote(unusable.firstgid)}, but it has to be a whole number of 1 or more.`,
    );
}
