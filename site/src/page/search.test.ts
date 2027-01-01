// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest';

import { createLevelUrl } from '../publishing/published-level.ts';
import type { PublishedLevel } from '../publishing/published-level.ts';
import { renderLevels } from '../publishing/render-levels.ts';
import { setUpSearch } from './search.ts';

const LEVELS = [createLevel('Alex', 'Ice Cave'), createLevel('Sam', 'Lava Maze'), createLevel('Sam', 'Tower')];

const ALL_NAMES = ['Ice Cave', 'Lava Maze', 'Tower'];

function createLevel(maker: string, name: string): PublishedLevel {
    return { name, maker, url: createLevelUrl(maker, name) };
}

/** Opens the page with these parameters, like a visitor who follows a link. */
function openPage(parameters = '', levels: readonly PublishedLevel[] = LEVELS): void {
    history.replaceState(null, '', `/levels/${parameters}`);
    document.body.innerHTML = renderLevels(levels);
    setUpSearch();
}

function find<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`There is no ${selector}`);

    return element;
}

function searchBox(): HTMLInputElement {
    return find<HTMLInputElement>('#search-text');
}

function type(text: string): void {
    searchBox().value = text;
    searchBox().dispatchEvent(new Event('input', { bubbles: true }));
}

function shownNames(): (string | undefined)[] {
    const items = [...document.querySelectorAll<HTMLElement>('#levels > li')];

    return items.filter((item) => !item.hidden).map((item) => item.dataset['name']);
}

function isShown(selector: string): boolean {
    return !find(selector).hidden;
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('opening the page', () => {
    test('without parameters shows an empty search box and every level', () => {
        openPage();

        expect(isShown('#search')).toBe(true);
        expect(searchBox().value).toBe('');
        expect(shownNames()).toEqual(ALL_NAMES);
        expect(find('#count').textContent).toBe('3 levels');
        expect(isShown('#maker-heading')).toBe(false);
        expect(isShown('#no-matches')).toBe(false);
        expect(isShown('#show-all')).toBe(false);
    });

    test('with q fills the search box and filters right away', () => {
        openPage('?q=lava');

        expect(searchBox().value).toBe('lava');
        expect(shownNames()).toEqual(['Lava Maze']);
        expect(find('#count').textContent).toBe('1 level');
    });

    test('with q and maker applies both', () => {
        openPage('?q=a&maker=sam');

        expect(searchBox().value).toBe('a');
        expect(shownNames()).toEqual(['Lava Maze', 'Tower']);

        openPage('?q=lava&maker=sam');

        expect(shownNames()).toEqual(['Lava Maze']);
    });

    test('with empty parameters shows every level', () => {
        openPage('?q=&maker=');

        expect(shownNames()).toEqual(ALL_NAMES);
        expect(isShown('#maker-heading')).toBe(false);
        expect(isShown('#show-all')).toBe(false);
    });

    test('without any levels changes nothing', () => {
        openPage('?q=lava&maker=Sam', []);

        expect(document.body.innerHTML).toBe(renderLevels([]));
    });
});

describe('the search text', () => {
    test.each(['lava', 'LAVA', 'sam lava', 'lava sam', '  lava  ', 'sam\u00a0 \tlava', 'av az'])(
        'finds Lava Maze by Sam with %j',
        (text) => {
            openPage();

            type(text);

            expect(shownNames()).toEqual(['Lava Maze']);
        },
    );

    test('finds every level of a maker by their name', () => {
        openPage();

        type('sam');

        expect(shownNames()).toEqual(['Lava Maze', 'Tower']);
        expect(find('#count').textContent).toBe('2 levels');
    });

    test.each(['lava alex', 'mazesam', 'sam lava x'])('finds nothing with %j', (text) => {
        openPage();

        type(text);

        expect(shownNames()).toEqual([]);
        expect(find('#count').textContent).toBe('0 levels');
        expect(isShown('#no-matches')).toBe(true);
        expect(isShown('#show-all')).toBe(true);
    });

    test('shows every level again with only spaces', () => {
        openPage('?q=nothing');

        type('   ');

        expect(shownNames()).toEqual(ALL_NAMES);
        expect(find('#count').textContent).toBe('3 levels');
        expect(isShown('#no-matches')).toBe(false);
        expect(isShown('#show-all')).toBe(false);
    });

    test('leaves the count alone if it stays the same, so that it is not announced again', () => {
        openPage();
        type('lava');
        const announced = find('#count').firstChild;

        type('lava m');

        expect(find('#count').firstChild).toBe(announced);
    });
});

describe('one maker', () => {
    test('shows only their levels, with a heading that spells them as in the list', () => {
        openPage('?maker=sAM');

        expect(shownNames()).toEqual(['Lava Maze', 'Tower']);
        expect(isShown('#maker-heading')).toBe(true);
        expect(find('#maker-heading').textContent).toBe('Levels by Sam');
        expect(isShown('#show-all')).toBe(true);
        expect(isShown('#no-matches')).toBe(false);
    });

    test('has to match the whole name', () => {
        openPage('?maker=Sa');

        expect(shownNames()).toEqual([]);
        expect(find('#maker-heading').textContent).toBe('Levels by Sa');
        expect(isShown('#no-matches')).toBe(true);
        expect(isShown('#show-all')).toBe(true);
    });

    test('keeps the spelling of the list when the search has no matches', () => {
        openPage('?maker=sam&q=nothing');

        expect(shownNames()).toEqual([]);
        expect(find('#maker-heading').textContent).toBe('Levels by Sam');
    });

    test('shows HTML in the URL as plain text', () => {
        const maker = '<img src=x>';

        openPage(`?maker=${encodeURIComponent(maker)}`);

        expect(find('#maker-heading').textContent).toBe(`Levels by ${maker}`);
        expect(document.querySelector('img')).toBeNull();
    });
});

describe('the URL while typing', () => {
    test('holds the text as it was typed', () => {
        openPage();

        type(' Lava & 100% ');

        expect(new URLSearchParams(location.search).get('q')).toBe(' Lava & 100% ');
    });

    test('keeps the path, the maker, other parameters and the fragment', () => {
        openPage('?maker=sam&theme=x#levels');

        type('lava');

        const parameters = Object.fromEntries(new URLSearchParams(location.search));
        expect(parameters).toEqual({ maker: 'sam', theme: 'x', q: 'lava' });
        expect(location.pathname).toBe('/levels/');
        expect(location.hash).toBe('#levels');
        expect(shownNames()).toEqual(['Lava Maze']);
    });

    test.each(['', '   '])('has no q with %j', (text) => {
        openPage('?q=lava&maker=Sam');

        type(text);

        expect(location.search).toBe('?maker=Sam');
    });

    test('adds nothing to the history of the browser', () => {
        openPage();
        const { length } = history;

        for (const text of ['l', 'la', 'lav', 'lava']) {
            type(text);
        }

        expect(location.search).toBe('?q=lava');
        expect(history.length).toBe(length);
    });
});
