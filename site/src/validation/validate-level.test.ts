import { describe, expect, test } from 'vitest';

import { createMinimalLevel, encodeLevel } from './minimal-level.fixture.ts';
import { createProblem, PROBLEM_SEVERITIES } from './problem.ts';
import type { Problem, ProblemCode } from './problem.ts';
import { validateLevel } from './validate-level.ts';

type Level = ReturnType<typeof createMinimalLevel>;

type LevelObject = Level['layers'][1]['objects'][number];

const FLIPPED_HORIZONTALLY = 2 ** 31;

/** Validates the minimal level after a change. */
function validateChanged(change: (level: Level) => void): Problem[] {
    const level = createMinimalLevel();
    change(level);

    return validateLevel(encodeLevel(level));
}

function validateText(text: string): Problem[] {
    return validateLevel(new TextEncoder().encode(text));
}

function codesOf(problems: readonly Problem[]): ProblemCode[] {
    return problems.map(({ code }) => code);
}

/** Expects one problem with the code and its severity, whose message contains every part. */
function expectOnly(problems: readonly Problem[], code: ProblemCode, ...messageParts: string[]): void {
    expect(problems).toEqual([createProblem(code, expect.any(String) as string)]);

    for (const part of messageParts) {
        expect(problems[0]?.message).toContain(part);
    }
}

function createObject(id: number, properties: Partial<LevelObject> = {}): LevelObject {
    return { id, name: '', type: '', x: 0, y: 0, width: 64, height: 64, ...properties };
}

function addLargeObjects(level: Level): void {
    level.tilesets.push({ firstgid: 40, source: 'LargeObjects.json' });
}

/** Adds a portal for each value of `properties`, with object ids from 101. */
function addPortals(level: Level, ...allProperties: unknown[]): void {
    addLargeObjects(level);

    allProperties.forEach((properties, index) => {
        level.layers[2].objects.push(createObject(101 + index, { gid: 40 + (index % 2), properties }));
    });
}

/** Writes tiles into `Ground`, from a position to the right. */
function setTiles(level: Level, column: number, row: number, gids: readonly number[]): void {
    level.layers[0].data.splice(row * level.width + column, gids.length, ...gids);
}

describe('a level without problems', () => {
    test('is the minimal level', () => {
        expect(validateLevel(encodeLevel(createMinimalLevel()))).toEqual([]);
    });

    test('may start with a byte order mark', () => {
        expect(validateText(`\ufeff${JSON.stringify(createMinimalLevel())}`)).toEqual([]);
    });

    test('may have its tilesets in another order, with other firstgids', () => {
        const problems = validateChanged((level) => {
            const [ground, chars, objects] = level.tilesets;
            objects.firstgid = 1;
            chars.firstgid = 17;
            ground.firstgid = 100;
            level.tilesets = [chars, ground, objects];

            level.layers[0].data = level.layers[0].data.map((gid) => (gid === 0 ? 0 : gid + 99));
            level.layers[1].objects.forEach((object) => (object.gid = (object.gid ?? 0) + 1));
            level.layers[2].objects.forEach((object) => {
                if (object.gid !== undefined) {
                    object.gid -= 23;
                }
            });
        });

        expect(problems).toEqual([]);
    });

    test.each(['Chars.json', 'C:\\tilesets\\Chars.json', 'a\\b/Chars.json'])(
        'may refer to a tileset as %s',
        (source) => {
            expect(validateChanged((level) => (level.tilesets[1].source = source))).toEqual([]);
        },
    );

    test('may have its layers in another order, and other layers', () => {
        const problems = validateChanged((level) => {
            level.layers.reverse();
            (level.layers as unknown[]).push({ name: 'Tutorial', type: 'objectgroup', objects: [{ id: 50 }] }, {});
        });

        expect(problems).toEqual([]);
    });

    test('may have a fairy', () => {
        const problems = validateChanged((level) => {
            level.tilesets[2].firstgid = 25;
            level.layers[2].objects.forEach((object) => {
                if (object.gid !== undefined) {
                    object.gid++;
                }
            });
            level.layers[1].objects.push(createObject(9, { gid: 24 }));
        });

        expect(problems).toEqual([]);
    });

    test('may use every known tile', () => {
        const problems = validateChanged((level) => {
            setTiles(level, 1, 1, [1, 2, 3, 4, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8, 9, 10, 11, 12]);
            setTiles(level, 1, 2, [13, 14, 15, 15, 15]);
        });

        expect(problems).toEqual([]);
    });

    test('may use every known object', () => {
        const problems = validateChanged((level) => {
            addLargeObjects(level);
            level.layers[1].objects.push(createObject(100, { gid: 22 }), createObject(101, { gid: 23 }));

            const gids = [24, 25, 26, 27, 28, 29, 30, 31, 34, 35, 36, 37, 38, 39, 40, 41, 42];
            level.layers[2].objects.push(...gids.map((gid) => createObject(200 + gid, { gid })));
        });

        expect(problems).toEqual([]);
    });

    test.each(['platform', 'window', 'cover', 'slider', 'hanging', 'pulley', 'roman'])(
        'may have an object without an id of type %s',
        (type) => {
            expect(validateChanged((level) => level.layers[2].objects.push(createObject(9, { type })))).toEqual([]);
        },
    );
});

describe('json', () => {
    test.each([
        ['empty text', ''],
        ['text that is cut off', '{"layers": ['],
        ['text after the end', '{} {}'],
        ['text that is not JSON', '<map></map>'],
    ])('is given for %s', (_, text) => {
        expectOnly(validateText(text), 'json');
    });

    test('is given for text that is not UTF-8', () => {
        const level = createMinimalLevel();
        level.name = '?';
        const content = encodeLevel(level);
        content[content.lastIndexOf('?'.charCodeAt(0))] = 0xff;

        expectOnly(validateLevel(content), 'json', 'UTF-8');
    });
});

describe('not-a-level', () => {
    test.each(['null', '[]', '1', '"level"', 'true', '{}'])('is given for %s', (text) => {
        expectOnly(validateText(text), 'not-a-level');
    });

    test.each([undefined, null, {}, 'a', [null], [1], [[]]])('is given for the layers or tilesets %j', (value) => {
        expectOnly(validateText(JSON.stringify({ ...createMinimalLevel(), layers: value })), 'not-a-level', 'layers');
        expectOnly(
            validateText(JSON.stringify({ ...createMinimalLevel(), tilesets: value })),
            'not-a-level',
            'tilesets',
        );
    });

    test('handles JSON that is nested very deeply', () => {
        expectOnly(validateText('['.repeat(400_000) + ']'.repeat(400_000)), 'not-a-level');
    });
});

describe('layer', () => {
    test.each([
        [0, 'Ground'],
        [1, 'Chars'],
        [2, 'Objects'],
    ])('is given when layer %i, %s, is missing', (index, name) => {
        expectOnly(
            validateChanged((level) => level.layers.splice(index, 1)),
            'layer',
            name,
        );
    });

    test.each([
        [0, 'Ground', 'objectgroup'],
        [1, 'Chars', 'tilelayer'],
        [2, 'Objects', undefined],
    ])('is given when layer %i, %s, has the type %s', (index, name, type) => {
        const problems = validateChanged((level) => Object.assign(level.layers[index] ?? {}, { type }));

        expectOnly(problems, 'layer', name, `\`${JSON.stringify(type)}\``);
    });

    test.each([undefined, null, {}, 'a', [null], [1], [[]]])('is given for the objects %j', (objects) => {
        expectOnly(
            validateChanged((level) => Object.assign(level.layers[1], { objects })),
            'layer',
            'Chars',
        );
        expectOnly(
            validateChanged((level) => Object.assign(level.layers[2], { objects })),
            'layer',
            'Objects',
        );
    });

    test('looks only at the first layer with a name', () => {
        const wrong = { name: 'Ground', type: 'objectgroup' };

        expect(validateChanged((level) => (level.layers as unknown[]).push(wrong))).toEqual([]);
        expectOnly(
            validateChanged((level) => (level.layers as unknown[]).unshift(wrong)),
            'layer',
        );
    });
});

describe('ground-encoding', () => {
    test.each([undefined, null, 'AQAAAAEAAAA=', {}, 1])('is given for the data %j', (data) => {
        expectOnly(
            validateChanged((level) => Object.assign(level.layers[0], { data })),
            'ground-encoding',
            'Ground',
        );
    });
});

describe('ground-size', () => {
    test('is given for one number short', () => {
        expectOnly(
            validateChanged((level) => level.layers[0].data.pop()),
            'ground-size',
            '239',
            '240',
        );
    });

    test('is given for one number too many', () => {
        expectOnly(
            validateChanged((level) => level.layers[0].data.push(0)),
            'ground-size',
            '241',
            '240',
        );
    });

    test.each([-1, 1.5, '1', null, [], {}])('is given for the tile %j', (tile) => {
        const problems = validateChanged((level) => ((level.layers[0].data as unknown[])[23] = tile));

        expectOnly(problems, 'ground-size', 'column 3, row 1', `\`${JSON.stringify(tile)}\``);
    });

    test('is one problem for several wrong tiles', () => {
        const problems = validateChanged((level) => setTiles(level, 1, 1, [-1, -2, -3]));

        expectOnly(problems, 'ground-size', '3', 'column 1, row 1');
    });

    test.each([undefined, 0, -20, 1.5, '20', null])('is given for the width or height %j', (size) => {
        expectOnly(
            validateChanged((level) => Object.assign(level, { width: size })),
            'ground-size',
            'width',
        );
        expectOnly(
            validateChanged((level) => Object.assign(level, { height: size })),
            'ground-size',
            'height',
        );
    });

    test('uses the size of the map, not that of the layer', () => {
        expect(validateChanged((level) => (level.layers[0].width = 5))).toEqual([]);
    });
});

describe('chars-tileset', () => {
    test('is given when the tileset is missing', () => {
        expectOnly(
            validateChanged((level) => level.tilesets.splice(1, 1)),
            'chars-tileset',
            'Chars.json',
        );
    });

    test.each([undefined, 0, -1, 1.5, '16', null])('is given for the firstgid %j', (firstgid) => {
        expectOnly(
            validateChanged((level) => Object.assign(level.tilesets[1], { firstgid })),
            'chars-tileset',
            'firstgid',
        );
    });

    test.each([undefined, null, 1, 'chars.json', 'MyChars.json', 'Chars.json/', ''])(
        'is given for the source %j',
        (source) => {
            expectOnly(
                validateChanged((level) => Object.assign(level.tilesets[1], { source })),
                'chars-tileset',
            );
        },
    );
});

describe('character', () => {
    test.each([
        [0, "Fireboy's spawn"],
        [1, "Watergirl's spawn"],
        [2, "Fireboy's door"],
        [3, "Watergirl's door"],
    ])('is given when object %i, %s, is missing', (index, character) => {
        expectOnly(
            validateChanged((level) => level.layers[1].objects.splice(index, 1)),
            'character',
            character,
        );
    });

    test('is given for each that is missing', () => {
        const problems = validateChanged((level) => {
            level.layers[1].objects = level.layers[1].objects.filter(({ gid }) => gid !== 16 && gid !== 19);
        });

        expect(codesOf(problems)).toEqual(['character', 'character']);
        expect(problems[0]?.message).toContain("Fireboy's spawn");
        expect(problems[1]?.message).toContain("Watergirl's door");
    });

    test('is given next to other problems', () => {
        const problems = validateChanged((level) => {
            level.layers[1].objects.splice(3, 1);
            addPortals(level, { portalId: 1 });
        });

        expect(codesOf(problems).sort()).toEqual(['character', 'portal-pair']);
    });
});

describe('portal-pair', () => {
    const list = (value: unknown): unknown => [
        { name: 'group', type: 'int', value: 5 },
        { name: 'portalId', type: 'int', value },
    ];

    test.each([
        ['one portal', [{ portalId: 3 }]],
        ['three portals', [{ portalId: 3 }, { portalId: 3 }, { portalId: 3 }]],
        ['one portal with a list of properties', [list(3)]],
        ['three portals with both forms', [list(3), { portalId: 3 }, list(3)]],
    ])('is given for %s', (_, allProperties) => {
        expectOnly(
            validateChanged((level) => addPortals(level, ...allProperties)),
            'portal-pair',
            '`3`',
            '`101`',
        );
    });

    test.each([
        ['with the same portalId', [{ portalId: 3 }, { portalId: 3 }]],
        ['with lists of properties', [list(3), list(3)]],
        ['with both forms', [list(3), { portalId: 3 }]],
        ['without properties', [undefined, undefined]],
        ['without a portalId', [{}, []]],
        ['of which one has the default', [{ portalId: 0 }, undefined]],
        ['with properties of an unexpected type', ['a', [null, 1, [], { name: 'portalId' }]]],
    ])('is not given for two portals %s', (_, allProperties) => {
        expect(validateChanged((level) => addPortals(level, ...allProperties))).toEqual([]);
    });

    test('is given for each portalId', () => {
        const problems = validateChanged((level) => addPortals(level, { portalId: 1 }, { portalId: '1' }));

        expect(codesOf(problems)).toEqual(['portal-pair', 'portal-pair']);
        expect(problems[0]?.message).toContain('`1`');
        expect(problems[1]?.message).toContain('`"1"`');
    });

    test('is not given for a fan', () => {
        const problems = validateChanged((level) => {
            addLargeObjects(level);
            level.layers[2].objects.push(createObject(9, { gid: 42 }));
        });

        expect(problems).toEqual([]);
    });
});

describe('narrow-pool', () => {
    test.each([
        ['water', 6],
        ['lava', 7],
        ['goo', 8],
        ['frozen water', 15],
    ])('is given for 1 or 2 tiles of %s, but not for 3', (liquid, gid) => {
        const place = (count: number) => {
            const tiles = Array.from({ length: count }, () => gid);

            return validateChanged((level) => setTiles(level, 4, 11, tiles));
        };

        // The minimal level has a pool from column 8, which these don't touch
        expectOnly(place(1), 'narrow-pool', liquid, 'column 4, row 11');
        expectOnly(place(2), 'narrow-pool', liquid, 'column 4, row 11', '2 tiles');
        expect(place(3)).toEqual([]);
    });

    test('is given for each of two liquids next to each other', () => {
        const problems = validateChanged((level) => setTiles(level, 1, 11, [6, 6, 15, 15]));

        expect(codesOf(problems)).toEqual(['narrow-pool', 'narrow-pool']);
    });

    test('does not join tiles at the end of a row with the next row', () => {
        const problems = validateChanged((level) => {
            setTiles(level, 18, 4, [6, 6]);
            setTiles(level, 0, 5, [6]);
        });

        expect(codesOf(problems)).toEqual(['narrow-pool', 'narrow-pool']);
        expect(problems[0]?.message).toContain('column 18, row 4');
        expect(problems[1]?.message).toContain('column 0, row 5');
    });

    test('is given for a pool in the last tile', () => {
        expectOnly(
            validateChanged((level) => setTiles(level, 19, 11, [6])),
            'narrow-pool',
        );
    });

    test('is not given when the size of the ground is wrong', () => {
        const problems = validateChanged((level) => {
            setTiles(level, 4, 11, [6]);
            level.layers[0].data.push(0);
        });

        expectOnly(problems, 'ground-size');
    });
});

describe('unknown-id', () => {
    test('is one warning for equal tiles, with a count and the first position', () => {
        const problems = validateChanged((level) => setTiles(level, 2, 3, [16, 16, 16]));

        expectOnly(problems, 'unknown-id', 'Ground', '`16`', '3 tiles', 'column 2, row 3');
    });

    test('is one warning for each id', () => {
        const problems = validateChanged((level) => setTiles(level, 2, 3, [16, 24, 16]));

        expect(codesOf(problems)).toEqual(['unknown-id', 'unknown-id']);
    });

    test('is still given when the size of the ground is wrong', () => {
        const problems = validateChanged((level) => {
            setTiles(level, 2, 3, [16]);
            level.layers[0].data.push(0);
        });

        expect(codesOf(problems).sort()).toEqual(['ground-size', 'unknown-id']);
    });

    test.each([0, 1, 24, 1000, 16.5, '16', null, [], {}])('is given for the id %j in Chars', (gid) => {
        const problems = validateChanged((level) => {
            level.layers[1].objects.push({ ...createObject(9), gid: gid as number });
        });

        expectOnly(problems, 'unknown-id', 'Chars', `\`${JSON.stringify(gid)}\``, '`9`');
    });

    test('is given for objects without an id in Chars', () => {
        const problems = validateChanged((level) => {
            level.layers[1].objects.push(createObject(9, { type: 'platform' }), createObject(10));
        });

        expectOnly(problems, 'unknown-id', 'Chars', '2 objects', '`9`');
    });

    test.each([1, 16, 32, 33, 43, 0, null, '24'])('is given for the id %j in Objects', (gid) => {
        const problems = validateChanged((level) => {
            addLargeObjects(level);
            level.layers[2].objects.push({ ...createObject(9, { type: 'platform' }), gid: gid as number });
        });

        expectOnly(problems, 'unknown-id', 'Objects', `\`${JSON.stringify(gid)}\``, '`9`');
    });

    test('is given for an id of a tileset that the games do not have', () => {
        const problems = validateChanged((level) => {
            (level.tilesets as unknown[]).push({ firstgid: 30, source: 'Mine.json' }, { firstgid: 35 });
            level.layers[2].objects.push(createObject(9, { gid: 30 }), createObject(10, { gid: 35 }));
        });

        expect(codesOf(problems)).toEqual(['unknown-id', 'unknown-id']);
        expect(problems[0]?.message).toContain('Mine.json');
    });

    test('is given for the tiles when Ground.json is missing', () => {
        const problems = validateChanged((level) => level.tilesets.splice(0, 1));

        expect(codesOf(problems)).toEqual(['unknown-id', 'unknown-id']);
        expect(problems[0]?.message).toContain('Ground.json');
    });

    test('explains flipping', () => {
        const flippedTile = validateChanged((level) => setTiles(level, 2, 3, [2 ** 29 + 1]));
        const flippedObject = validateChanged((level) => {
            level.layers[2].objects.push(createObject(9, { gid: FLIPPED_HORIZONTALLY + 24 }));
        });

        expectOnly(flippedTile, 'unknown-id', 'flip', 'column 2, row 3');
        expectOnly(flippedObject, 'unknown-id', 'flip', '`9`');
    });

    test('does not blame flipping for an id just below 2^29', () => {
        const [problem] = validateChanged((level) => setTiles(level, 2, 3, [2 ** 29 - 1]));

        expect(problem?.code).toBe('unknown-id');
        expect(problem?.message).not.toContain('flip');
    });

    test('is not given for Chars without a usable tileset', () => {
        const problems = validateChanged((level) => {
            level.tilesets.splice(1, 1);
            level.layers[1].objects.push(createObject(9));
        });

        expectOnly(problems, 'chars-tileset');
    });
});

describe('unknown-type', () => {
    test.each(['Platform', 'constructor', 'pusher', 1, [], {}])('is given for the type %j', (type) => {
        const problems = validateChanged((level) => {
            level.layers[2].objects.push({ ...createObject(9), type: type as string });
        });

        expectOnly(problems, 'unknown-type', `\`${JSON.stringify(type)}\``, '`9`');
    });

    test('is one warning for all objects without a type', () => {
        const problems = validateChanged((level) => {
            level.layers[2].objects.push(createObject(9), {
                ...createObject(10),
                type: undefined as unknown as string,
            });
        });

        expectOnly(problems, 'unknown-type', '2 objects', '`9`');
    });

    test('is one warning for equal types, with a count', () => {
        const problems = validateChanged((level) => {
            level.layers[2].objects.push(
                createObject(9, { type: 'door' }),
                createObject(10, { type: 'tree' }),
                createObject(11, { type: 'door' }),
            );
        });

        expect(codesOf(problems)).toEqual(['unknown-type', 'unknown-type']);
        expect(problems[0]?.message).toContain('2 objects');
    });
});

describe('any input', () => {
    test('gives the severity that belongs to the code', () => {
        const problems = validateChanged((level) => {
            level.layers[1].objects.splice(0, 1);
            setTiles(level, 4, 11, [6]);
        });

        expect(problems.length).toBeGreaterThan(1);
        for (const { code, severity } of problems) {
            expect(severity).toBe(PROBLEM_SEVERITIES[code]);
        }
    });

    test('shows values from the level only in a code span', () => {
        const evil = '`</b> @sam [x](y)\n';
        const problems = validateChanged((level) => {
            (level.tilesets as unknown[]).push({ firstgid: 30, source: evil });
            level.layers[2].objects.push(
                { ...createObject(1), id: evil as unknown as number, type: evil },
                { ...createObject(1), id: evil as unknown as number, gid: evil as unknown as number },
                createObject(2, { gid: 30 }),
            );
            addPortals(level, { portalId: evil });
            Object.assign(level.layers[0], { type: evil });
            Object.assign(level, { width: evil });
        });

        expect(problems.length).toBeGreaterThanOrEqual(5);
        for (const { message } of problems) {
            const outsideCodeSpans = message.replaceAll(/`[^`]*`/g, '');
            expect(outsideCodeSpans).not.toMatch(/[`@<[\n]/);
        }
    });

    test('says where an object without a usable object id is', () => {
        const problems = validateChanged((level) => {
            level.layers[2].objects.push({ ...createObject(1, { type: 'door' }), id: undefined as unknown as number });
        });

        expectOnly(problems, 'unknown-type', 'position 2');
    });

    test('may hold a great many problems', { timeout: 30_000 }, () => {
        const count = 200_000;
        const problems = validateChanged((level) => {
            level.width = count;
            level.height = 1;
            level.layers[0].data = Array.from({ length: count }, (_, index) => 1000 + index);
            for (let id = 0; id < count; id++) {
                level.layers[2].objects.push(createObject(id, { type: `type ${id}` }));
            }
            (level.tilesets as unknown[]).push(
                ...Array.from({ length: 30_000 }, (_, index) => ({ firstgid: 1000 + 5 * index })),
            );
        });

        expect(problems).toHaveLength(2 * count);
    });

    test('may hold very deep values', () => {
        const depth = 200_000;
        const deep = '['.repeat(depth) + ']'.repeat(depth);
        const text = JSON.stringify(
            ((level) => {
                const wrong = { id: 'DEEP', type: 'DEEP' };
                const portal = createObject(9, { gid: 40, properties: { portalId: 'DEEP' } });
                addLargeObjects(level);
                (level.layers[2].objects as unknown[]).push(wrong, { ...wrong, gid: 'DEEP' }, portal);
                return level;
            })(createMinimalLevel()),
        ).replaceAll('"DEEP"', deep);

        expect(codesOf(validateText(text)).sort()).toEqual(['portal-pair', 'unknown-id', 'unknown-type']);
    });
});
