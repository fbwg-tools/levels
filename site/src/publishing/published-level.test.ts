import { describe, expect, test } from 'vitest';

import { createInfoUrl } from './published-level.ts';

describe('createInfoUrl', () => {
    test('gives the info file of a level, relative to the index', () => {
        expect(createInfoUrl('Sam', 'Maze')).toBe('info/Sam/Maze.json');
    });

    test('encodes a space in the name', () => {
        expect(createInfoUrl('Sam', 'Lava Maze')).toBe('info/Sam/Lava%20Maze.json');
    });

    test('encodes characters that mean something in a URL, in the maker and the name', () => {
        expect(createInfoUrl('a/b?', '50% #1')).toBe('info/a%2Fb%3F/50%25%20%231.json');
    });

    test('encodes characters outside ASCII as UTF-8', () => {
        expect(createInfoUrl('Zoë', '溶岩')).toBe('info/Zo%C3%AB/%E6%BA%B6%E5%B2%A9.json');
    });

    test('gives makers with a level of the same name different URLs', () => {
        expect(createInfoUrl('Sam', 'Maze')).not.toBe(createInfoUrl('Alex', 'Maze'));
    });
});
