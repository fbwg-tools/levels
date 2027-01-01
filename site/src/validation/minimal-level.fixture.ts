interface Tileset {
    firstgid: number;
    source: string;
    [key: string]: unknown;
}

interface LevelObject {
    id: number;
    gid?: number;
    name: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    properties?: unknown;
    [key: string]: unknown;
}

interface TileLayer {
    name: string;
    type: string;
    width: number;
    height: number;
    data: number[];
    [key: string]: unknown;
}

interface ObjectLayer {
    name: string;
    type: string;
    objects: LevelObject[];
    [key: string]: unknown;
}

interface MinimalLevel {
    width: number;
    height: number;
    /** `Ground.json`, `Chars.json` and `Objects.json`. */
    tilesets: [Tileset, Tileset, Tileset];
    /** `Ground`, `Chars` and `Objects`. */
    layers: [TileLayer, ObjectLayer, ObjectLayer];
    [key: string]: unknown;
}

/**
 * Creates a new copy of the smallest level without problems, which a test may change freely.
 *
 * It is examples/minimal-level.json of https://github.com/fbwg-tools/docs, copyright (c) 2026 Twan Kuipers, MIT.
 */
export function createMinimalLevel(): MinimalLevel {
    return {
        type: 'map',
        version: 1,
        orientation: 'orthogonal',
        renderorder: 'right-down',
        infinite: false,
        width: 20,
        height: 12,
        tilewidth: 32,
        tileheight: 32,
        nextobjectid: 9,
        tilesets: [
            { firstgid: 1, source: '../../../assets/tilemaps/tilesets/Ground.json' },
            { firstgid: 16, source: '../../../assets/tilemaps/tilesets/Chars.json' },
            { firstgid: 24, source: '../../../assets/tilemaps/tilesets/Objects.json' },
        ],
        layers: [
            {
                name: 'Ground',
                type: 'tilelayer',
                visible: true,
                opacity: 1,
                x: 0,
                y: 0,
                width: 20,
                height: 12,
                // prettier-ignore
                data: [
                    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
                    1, 1, 1, 1, 1, 1, 1, 1, 6, 6, 6, 1, 1, 1, 1, 1, 1, 1, 1, 1,
                ],
            },
            {
                name: 'Chars',
                type: 'objectgroup',
                visible: true,
                opacity: 1,
                x: 0,
                y: 0,
                objects: [
                    {
                        id: 1,
                        gid: 16,
                        name: '',
                        type: '',
                        visible: true,
                        x: 32,
                        y: 352,
                        width: 64,
                        height: 64,
                        rotation: 0,
                    },
                    {
                        id: 2,
                        gid: 17,
                        name: '',
                        type: '',
                        visible: true,
                        x: 96,
                        y: 352,
                        width: 64,
                        height: 64,
                        rotation: 0,
                    },
                    {
                        id: 3,
                        gid: 18,
                        name: '',
                        type: '',
                        visible: true,
                        x: 480,
                        y: 352,
                        width: 64,
                        height: 64,
                        rotation: 0,
                    },
                    {
                        id: 4,
                        gid: 19,
                        name: '',
                        type: '',
                        visible: true,
                        x: 544,
                        y: 352,
                        width: 64,
                        height: 64,
                        rotation: 0,
                    },
                    {
                        id: 5,
                        gid: 20,
                        name: '',
                        type: '',
                        visible: true,
                        x: 160,
                        y: 352,
                        width: 64,
                        height: 64,
                        rotation: 0,
                    },
                    {
                        id: 6,
                        gid: 21,
                        name: '',
                        type: '',
                        visible: true,
                        x: 256,
                        y: 288,
                        width: 64,
                        height: 64,
                        rotation: 0,
                    },
                ],
            },
            {
                name: 'Objects',
                type: 'objectgroup',
                visible: true,
                opacity: 1,
                x: 0,
                y: 0,
                objects: [
                    {
                        id: 7,
                        gid: 24,
                        name: '',
                        type: '',
                        visible: true,
                        x: 192,
                        y: 352,
                        width: 64,
                        height: 64,
                        rotation: 0,
                        properties: { group: 1 },
                    },
                    {
                        id: 8,
                        name: '',
                        type: 'platform',
                        visible: true,
                        x: 384,
                        y: 320,
                        width: 96,
                        height: 32,
                        rotation: 0,
                        properties: { group: 1, dx: 0, dy: -3 },
                    },
                ],
            },
        ],
    };
}

/** Encodes a level, or anything else that JSON can hold, like the content of a file. */
export function encodeLevel(level: unknown): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(level));
}
