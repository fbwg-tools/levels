import { API_FOLDER } from './published-level.ts';
import type { PublishedLevel } from './published-level.ts';

/** The comment in index.html that the list replaces. */
export const LEVELS_PLACEHOLDER = '<!-- levels -->';

const SUBMIT_URL = 'https://github.com/fbwg-tools/levels#submit-a-level';

const HTML_ESCAPES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/** Renders the content of `<main>`. The levels have to be sorted already. */
export function renderLevels(levels: readonly PublishedLevel[]): string {
    if (levels.length === 0) {
        return `<p id="no-levels">There are no levels yet. <a href="${SUBMIT_URL}">Submit the first one</a></p>`;
    }

    // Everything that needs JavaScript is hidden, and the scripts show it
    return `<div id="search" role="search" hidden>
    <label for="search-text">Search by name or maker</label>
    <input id="search-text" type="search" autocomplete="off" />
</div>
<h2 id="maker-heading" hidden></h2>
<p id="count" role="status">${levels.length} ${levels.length === 1 ? 'level' : 'levels'}</p>
<p id="no-matches" hidden>No levels found.</p>
<p id="show-all" hidden><a href="./">Show all levels</a></p>
<ul id="levels">
${levels.map(renderLevel).join('\n')}
</ul>`;
}

function renderLevel({ name, maker, url }: PublishedLevel, index: number): string {
    const id = `level-${index + 1}`;
    const safeName = escapeHtml(name);
    const safeMaker = escapeHtml(maker);
    const makerLink = escapeHtml(`?maker=${encodeURIComponent(maker)}`);
    const downloadLink = escapeHtml(`${API_FOLDER}/${url}`);

    return `    <li data-name="${safeName}" data-maker="${safeMaker}">
        <span class="level-name" id="${id}">${safeName}</span>
        <span class="level-maker">by <a href="${makerLink}">${safeMaker}</a></span>
        <a class="level-download" href="${downloadLink}" download="${safeName}.json" aria-describedby="${id}">Download</a>
        <button class="level-copy" type="button" aria-describedby="${id}" hidden>Copy JSON</button>
        <span class="level-message" role="status"></span>
    </li>`;
}

/** Makes text safe to put in an element or a quoted attribute. */
function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}
