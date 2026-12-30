import { isJsonObject } from './level-map.ts';
import type { JsonObject } from './level-map.ts';
import type { LevelTilesets, TilesetName } from './level-tilesets.ts';
import { countOf, describeObject, explainUnknownId, groupUnknown, locateFirst } from './level-unknown.ts';
import { createProblem, quote } from './problem.ts';
import type { Problem } from './problem.ts';

const DEFAULT_PORTAL_ID = 0;

const MAX_LISTED_PORTALS = 5;

/** What a level can't do without, by local id in `Chars.json`. */
const CHARACTERS = ["Fireboy's spawn", "Watergirl's spawn", "Fireboy's door", "Watergirl's door"];

/** The local ids of portals in `LargeObjects.json`. */
const PORTALS: ReadonlySet<number | undefined> = new Set([0, 1]);

/** What the games recognise by its type, without an id. */
const KNOWN_TYPES: ReadonlySet<unknown> = new Set([
    'platform',
    'window',
    'cover',
    'slider',
    'hanging',
    'pulley',
    'roman',
]);

/** Stands for the type of an object that is recognised by its id. */
const WITH_ID = Symbol('with id');

/** Checks the objects in `Chars`, for a level that has a usable `Chars.json`. */
export function checkChars(objects: readonly JsonObject[], tilesets: LevelTilesets): Problem[] {
    const present = new Set(objects.map(({ gid }) => tilesets.localIdIn('Chars.json', gid)));
    const missing = CHARACTERS.filter((_, localId) => !present.has(localId));

    return [
        ...missing.map((character) =>
            createProblem('character', `${character} is missing. Add it to the layer \`Chars\`.`),
        ),
        ...checkObjectIds('Chars', objects, tilesets, ['Chars.json']),
    ];
}

/** Checks the objects in `Objects`. */
export function checkObjects(objects: readonly JsonObject[], tilesets: LevelTilesets): Problem[] {
    return [
        ...checkPortals(objects, tilesets),
        ...checkObjectIds('Objects', objects, tilesets, ['Objects.json', 'LargeObjects.json']),
        ...checkTypes(objects),
    ];
}

function checkObjectIds(
    layer: 'Chars' | 'Objects',
    objects: readonly JsonObject[],
    tilesets: LevelTilesets,
    expected: readonly TilesetName[],
): Problem[] {
    // Only an object in Objects may do without an id, and then it is judged by its type
    const isFine = (gid: unknown): boolean =>
        gid === undefined ? layer === 'Objects' : tilesets.isKnown(gid, expected);

    const groups = groupUnknown(
        objects.map(({ gid }) => gid),
        isFine,
    );

    return groups.map(({ value, count, firstIndex }) => {
        const place = locateFirst(count, describeObject(objects, firstIndex));
        const start = `The layer \`${layer}\` has ${countOf(count, 'object')}`;

        return createProblem(
            'unknown-id',
            value === undefined
                ? `${start} without an id, which the games don't know there. ${place} Use only objects from the tileset \`Chars.json\` in this layer.`
                : `${start} with the unknown id ${quote(value)}. ${place} ${explainUnknownId(value, tilesets, expected)}`,
        );
    });
}

function checkTypes(objects: readonly JsonObject[]): Problem[] {
    // An object with an id gets its type from the tileset. An empty type is the same as none
    const groups = groupUnknown(
        objects.map(({ gid, type = '' }) => (gid === undefined ? type : WITH_ID)),
        (type) => type === WITH_ID || KNOWN_TYPES.has(type),
    );

    return groups.map(({ value, count, firstIndex }) => {
        const place = locateFirst(count, describeObject(objects, firstIndex));
        const start = `The layer \`Objects\` has ${countOf(count, 'object')}`;

        return createProblem(
            'unknown-type',
            value === ''
                ? `${start} without an id or a type. ${place} Give it a type, such as \`platform\`.`
                : `${start} of the unknown type ${quote(value)}. ${place} The games skip it. Types are case-sensitive.`,
        );
    });
}

function checkPortals(objects: readonly JsonObject[], tilesets: LevelTilesets): Problem[] {
    const indexesByPortalId = new Map<unknown, number[]>();

    objects.forEach(({ gid, properties }, index) => {
        if (!PORTALS.has(tilesets.localIdIn('LargeObjects.json', gid))) return;

        const portalId = readPortalId(properties);
        const indexes = indexesByPortalId.get(portalId);
        if (indexes === undefined) {
            indexesByPortalId.set(portalId, [index]);
        } else {
            indexes.push(index);
        }
    });

    return [...indexesByPortalId]
        .filter(([, indexes]) => indexes.length !== 2)
        .map(([portalId, indexes]) => {
            const listed = indexes.slice(0, MAX_LISTED_PORTALS).map((index) => describeObject(objects, index));
            const rest = indexes.length - listed.length;
            const places = `${listed.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;

            return createProblem(
                'portal-pair',
                `The \`portalId\` ${quote(portalId)} belongs to ${countOf(indexes.length, 'portal')}, but it has to be exactly 2: ${places}. A portal without a \`portalId\` has ${DEFAULT_PORTAL_ID}.`,
            );
        });
}

/** Reads `portalId` from either form of properties: an object, or a list of names and values. */
function readPortalId(properties: unknown): unknown {
    if (isJsonObject(properties)) return withDefault(properties.portalId);
    if (!Array.isArray(properties)) return DEFAULT_PORTAL_ID;

    const list: readonly unknown[] = properties;
    const property = list.filter(isJsonObject).findLast(({ name }) => name === 'portalId');

    return withDefault(property?.value);
}

/** Only a missing `portalId` gets the default: `null` is a value of its own. */
function withDefault(portalId: unknown): unknown {
    return portalId === undefined ? DEFAULT_PORTAL_ID : portalId;
}
