// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest';

import { createLevelUrl } from './published-level.ts';
import type { PublishedLevel } from './published-level.ts';
import { renderLevels } from './render-levels.ts';

const PAGE_URL = 'https://example.com/levels/';

const HOSTILE_MAKER = `<img src=x onerror=alert(1)>"'&`;

function createLevel(maker: string, name: string): PublishedLevel {
    return { name, maker, url: createLevelUrl(maker, name) };
}

/** Puts the rendered levels in the document, like the build puts them in the page. */
function showLevels(...levels: PublishedLevel[]): void {
    document.body.innerHTML = renderLevels(levels);
}

function find(selector: string): Element {
    const element = document.querySelector(selector);
    if (!element) throw new Error(`There is no ${selector}`);

    return element;
}

function listItems(): Element[] {
    return [...document.querySelectorAll('#levels > li')];
}

function resolveLink(selector: string): URL {
    return new URL(find(selector).getAttribute('href') ?? '', PAGE_URL);
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('the list', () => {
    test('shows the name and maker of each level, in the given order', () => {
        showLevels(createLevel('Sam', 'Tower'), createLevel('Alex', 'Lava Maze'), createLevel('Sam', 'Lava Maze'));

        const levels = listItems().map((item) => [
            item.querySelector('.level-name')?.textContent,
            item.querySelector('.level-maker')?.textContent,
        ]);
        expect(levels).toEqual([
            ['Tower', 'by Sam'],
            ['Lava Maze', 'by Alex'],
            ['Lava Maze', 'by Sam'],
        ]);
    });

    test('holds the name and maker as data for the search', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        const item = find('#levels > li');
        expect(item.getAttribute('data-name')).toBe('Lava Maze');
        expect(item.getAttribute('data-maker')).toBe('Sam');
    });

    test('links a maker to the page with only their levels', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        expect(resolveLink('.level-maker a').href).toBe(`${PAGE_URL}?maker=Sam`);
    });

    test('downloads the level from the endpoint under its own name', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        expect(resolveLink('.level-download').href).toBe(`${PAGE_URL}api/v1/levels/Sam/Lava%20Maze.json`);
        expect(find('.level-download').getAttribute('download')).toBe('Lava Maze.json');
        expect(find('.level-download').textContent).toBe('Download');
    });

    test('describes the download and copy button of each level with its own name', () => {
        showLevels(createLevel('Alex', 'Lava Maze'), createLevel('Sam', 'Tower'));

        const descriptions = listItems().map((item) =>
            ['.level-download', '.level-copy'].map((selector) => {
                const id = item.querySelector(selector)?.getAttribute('aria-describedby') ?? '';

                return document.getElementById(id)?.textContent;
            }),
        );
        expect(descriptions).toEqual([
            ['Lava Maze', 'Lava Maze'],
            ['Tower', 'Tower'],
        ]);
    });

    test('has an empty message for each level that screen readers announce', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        expect(find('.level-message').getAttribute('role')).toBe('status');
        expect(find('.level-message').textContent).toBe('');
    });
});

describe('the count', () => {
    test('says 1 level for one level', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        expect(find('#count').textContent).toBe('1 level');
        expect(find('#count').getAttribute('role')).toBe('status');
    });

    test('says 2 levels for two levels', () => {
        showLevels(createLevel('Alex', 'Lava Maze'), createLevel('Sam', 'Lava Maze'));

        expect(find('#count').textContent).toBe('2 levels');
    });
});

describe('without JavaScript', () => {
    test('hides everything that needs it, and shows the count, the levels and the downloads', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        const hidden = [...document.querySelectorAll('[hidden]')].map((element) => element.id || element.className);
        expect(hidden).toEqual(['search', 'maker-heading', 'no-matches', 'show-all', 'level-copy']);
    });

    test('has the texts that the scripts show later', () => {
        showLevels(createLevel('Sam', 'Lava Maze'));

        expect(find('label[for="search-text"]').textContent).toBe('Search by name or maker');
        expect(find('input#search-text').getAttribute('type')).toBe('search');
        expect(find('#no-matches').textContent).toBe('No levels found.');
        expect(find('#show-all').textContent).toBe('Show all levels');
        expect(resolveLink('#show-all a').href).toBe(PAGE_URL);
        expect(find('button.level-copy').textContent).toBe('Copy JSON');
    });
});

describe('without levels', () => {
    test('shows only that there are none, with a link to how to submit one', () => {
        showLevels();

        expect([...document.body.children].map(({ id }) => id)).toEqual(['no-levels']);
        expect(find('#no-levels').textContent.trim()).toBe('There are no levels yet. Submit the first one');
        expect(find('#no-levels a').getAttribute('href')).toBe('https://github.com/fbwg-tools/levels#submit-a-level');
    });
});

describe('a maker with HTML in their name', () => {
    test('is shown as plain text', () => {
        showLevels(createLevel(HOSTILE_MAKER, 'Lava Maze'));

        expect(document.querySelector('img')).toBeNull();
        expect(listItems()).toHaveLength(1);
        expect(find('.level-maker').textContent).toBe(`by ${HOSTILE_MAKER}`);
        expect(find('#levels > li').getAttribute('data-maker')).toBe(HOSTILE_MAKER);
    });

    test('has links that decode to the same name', () => {
        showLevels(createLevel(HOSTILE_MAKER, 'Lava Maze'));

        const levelPath = resolveLink('.level-download').pathname.split('/').map(decodeURIComponent);
        expect(resolveLink('.level-maker a').searchParams.get('maker')).toBe(HOSTILE_MAKER);
        expect(levelPath).toEqual(['', 'levels', 'api', 'v1', 'levels', HOSTILE_MAKER, 'Lava Maze.json']);
    });
});
