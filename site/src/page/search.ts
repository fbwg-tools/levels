interface ListedLevel {
    readonly item: HTMLElement;
    readonly name: string;
    readonly maker: string;
}

/** Lets the visitor filter the list of levels, and keeps the search in the URL. */
export function setUpSearch(): void {
    const list = document.querySelector('#levels');
    if (!list) return;

    const levels = readLevels(list);
    const parameters = new URLSearchParams(location.search);
    const maker = parameters.get('maker') ?? '';
    const searchBox = findElement<HTMLInputElement>('#search-text');

    searchBox.value = parameters.get('q') ?? '';
    findElement('#search').hidden = false;
    showMakerHeading(levels, maker);
    filterLevels(levels, searchBox.value, maker);

    searchBox.addEventListener('input', () => {
        // The URL comes last, because Safari throws if it changes too often
        filterLevels(levels, searchBox.value, maker);
        updateUrl(searchBox.value);
    });
}

function readLevels(list: Element): ListedLevel[] {
    return [...list.querySelectorAll<HTMLElement>(':scope > li')].map((item) => ({
        item,
        name: item.dataset['name'] ?? '',
        maker: item.dataset['maker'] ?? '',
    }));
}

function showMakerHeading(levels: readonly ListedLevel[], maker: string): void {
    if (!maker) return;

    const listedMaker = levels.find((level) => isSameMaker(level.maker, maker))?.maker;
    const heading = findElement('#maker-heading');

    heading.textContent = `Levels by ${listedMaker ?? maker}`;
    heading.hidden = false;
}

/** Shows only the levels that match the text, and that are by the maker if there is one. */
function filterLevels(levels: readonly ListedLevel[], text: string, maker: string): void {
    const words = text.toLowerCase().split(/\s+/);
    let shown = 0;

    for (const level of levels) {
        const matches = (!maker || isSameMaker(level.maker, maker)) && matchesWords(level, words);

        level.item.hidden = !matches;

        if (matches) {
            shown++;
        }
    }

    showCount(shown);
    findElement('#no-matches').hidden = shown > 0;
    findElement('#show-all').hidden = !maker && shown > 0;
}

/** Whether every word is in the name or in the maker. An empty word is in everything. */
function matchesWords({ name, maker }: ListedLevel, words: readonly string[]): boolean {
    const lowerName = name.toLowerCase();
    const lowerMaker = maker.toLowerCase();

    return words.every((word) => lowerName.includes(word) || lowerMaker.includes(word));
}

function isSameMaker(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
}

function showCount(shown: number): void {
    const count = findElement('#count');
    const text = `${shown} ${shown === 1 ? 'level' : 'levels'}`;

    // Screen readers may announce the same text again if it is set again
    if (count.textContent !== text) {
        count.textContent = text;
    }
}

/** Puts the text in the URL without adding to the history, and keeps everything else in it. */
function updateUrl(text: string): void {
    const url = new URL(location.href);

    if (text.trim()) {
        url.searchParams.set('q', text);
    } else {
        url.searchParams.delete('q');
    }

    history.replaceState(history.state, '', url);
}

function findElement<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`The page has no ${selector}`);

    return element;
}
