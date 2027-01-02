// @vitest-environment jsdom
import { expect, test } from 'vitest';

import { createLevelUrl } from '../publishing/published-level.ts';
import { renderLevels } from '../publishing/render-levels.ts';

test('loading the script shows the search box and every copy button', async () => {
    document.body.innerHTML = renderLevels([
        { name: 'Ice Cave', maker: 'Alex', url: createLevelUrl('Alex', 'Ice Cave') },
        { name: 'Lava Maze', maker: 'Sam', url: createLevelUrl('Sam', 'Lava Maze') },
    ]);

    await import('./main.ts');

    const search = document.querySelector<HTMLElement>('#search');
    const buttons = [...document.querySelectorAll<HTMLElement>('.level-copy')];

    expect(search?.hidden).toBe(false);
    expect(buttons.map((button) => button.hidden)).toEqual([false, false]);
});
