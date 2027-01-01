const COPY_TEXT = 'Copy JSON';

const COPIED_TEXT = 'Copied';

const COPIED_DURATION_MS = 2000;

const FAILURE_TEXT = "Couldn't copy. Download the level instead.";

/** Shows the copy buttons, and lets each put the JSON of its level on the clipboard. */
export function setUpCopyButtons(): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>('.level-copy')) {
        const level = button.closest('li');
        const download = level?.querySelector<HTMLAnchorElement>('.level-download');
        const message = level?.querySelector<HTMLElement>('.level-message');
        if (!download || !message) continue;

        setUpCopyButton(button, download.href, message);
    }
}

function setUpCopyButton(button: HTMLButtonElement, url: string, message: HTMLElement): void {
    let lastAttempt = 0;
    let copiedTimer: number | undefined;

    async function copy(): Promise<void> {
        const attempt = ++lastAttempt;
        message.textContent = '';

        const isCopied = await copyLevel(url);

        // A later click decides what the visitor sees
        if (attempt !== lastAttempt) return;

        window.clearTimeout(copiedTimer);

        if (!isCopied) {
            button.textContent = COPY_TEXT;
            message.textContent = FAILURE_TEXT;
            return;
        }

        button.textContent = COPIED_TEXT;
        copiedTimer = window.setTimeout(() => {
            button.textContent = COPY_TEXT;
        }, COPIED_DURATION_MS);
    }

    button.addEventListener('click', () => void copy());
    button.hidden = false;
}

/** Returns false if the level can't be loaded or copied. */
async function copyLevel(url: string): Promise<boolean> {
    try {
        // Safari refuses the clipboard after an await, so the item gets a promise of the text.
        // In a browser without the clipboard or ClipboardItem, this throws.
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': loadLevel(url) })]);

        return true;
    } catch {
        return false;
    }
}

async function loadLevel(url: string): Promise<Blob> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Loading the level failed with status ${response.status}`);

    // text() drops a byte order mark, which blob() would keep
    return new Blob([await response.text()], { type: 'text/plain' });
}
