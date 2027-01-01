import { createProblem, quote } from './problem.ts';
import type { Problem } from './problem.ts';

/** An object from JSON, of which nothing is known yet. */
export type JsonObject = Readonly<Record<string, unknown>>;

export interface LevelMap {
    readonly width: unknown;
    readonly height: unknown;
    readonly layers: readonly JsonObject[];
    readonly tilesets: readonly JsonObject[];
}

/** The parts of a level that can be read. A layer is missing if it has a problem of its own. */
export interface LevelLayers {
    readonly ground?: JsonObject;
    readonly chars?: readonly JsonObject[];
    readonly objects?: readonly JsonObject[];
    readonly problems: readonly Problem[];
}

/** Reads the content of a level file, or gives the problem that makes it impossible to read any further. */
export function readLevelMap(content: Uint8Array): LevelMap | Problem {
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    } catch {
        return createProblem('json', 'The file is not text in UTF-8. Export the level from Tiled as JSON again.');
    }

    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (error) {
        return createProblem(
            'json',
            `The file is not valid JSON${describeJsonError(error)}. Export the level from Tiled as JSON again.`,
        );
    }

    return narrowLevelMap(json);
}

/** Finds the layers that every level needs, by name. The first layer with a name counts. */
export function readLayers({ layers }: LevelMap): LevelLayers {
    const problems: Problem[] = [];

    const findLayer = (name: string, type: string): JsonObject | undefined => {
        const layer = layers.find((candidate) => candidate.name === name);
        if (layer?.type === type) return layer;

        problems.push(
            createProblem(
                'layer',
                layer === undefined
                    ? `The layer \`${name}\` is missing. Add a layer with exactly that name and the type \`${type}\`.`
                    : `The layer \`${name}\` has the type ${quote(layer.type)}, but it has to be \`${type}\`.`,
            ),
        );
        return undefined;
    };

    const findObjects = (name: string): readonly JsonObject[] | undefined => {
        const layer = findLayer(name, 'objectgroup');
        if (layer === undefined) return undefined;
        if (isObjectList(layer.objects)) return layer.objects;

        problems.push(createProblem('layer', `The \`objects\` of the layer \`${name}\` have to be a list of objects.`));
        return undefined;
    };

    const ground = findLayer('Ground', 'tilelayer');
    const chars = findObjects('Chars');
    const objects = findObjects('Objects');

    return { ground, chars, objects, problems };
}

/** Whether a value is an object in the sense of JSON, so not a list or `null`. */
export function isJsonObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether a value is a whole number of at least `minimum`. */
export function isWholeNumber(value: unknown, minimum: number): value is number {
    return Number.isInteger(value) && (value as number) >= minimum;
}

function narrowLevelMap(json: unknown): LevelMap | Problem {
    if (!isJsonObject(json)) {
        return createProblem('not-a-level', 'The file is JSON, but not a Tiled map with `layers` and `tilesets`.');
    }

    const { width, height, layers, tilesets } = json;
    if (isObjectList(layers) && isObjectList(tilesets)) return { width, height, layers, tilesets };

    const wrongLists = [
        ...(isObjectList(layers) ? [] : ['`layers`']),
        ...(isObjectList(tilesets) ? [] : ['`tilesets`']),
    ];

    return createProblem(
        'not-a-level',
        `The file is not a Tiled map: ${wrongLists.join(' and ')} should be there, as a list of objects.`,
    );
}

function isObjectList(value: unknown): value is readonly JsonObject[] {
    return Array.isArray(value) && value.every(isJsonObject);
}

/** Takes only the position from the error, because its text can quote the file. */
function describeJsonError(error: unknown): string {
    const position = error instanceof Error ? /\(line (\d+) column (\d+)\)$/.exec(error.message) : null;

    return position === null ? '' : `: it goes wrong at line ${position[1]}, column ${position[2]}`;
}
