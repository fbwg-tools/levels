/** Where the endpoint is, relative to the page. */
export const API_FOLDER = 'api/v1';

export interface PublishedLevel {
    readonly name: string;
    readonly maker: string;
    /** Relative to the URL of the index, and percent-encoded. */
    readonly url: string;
}

/** Gives the URL of a level for the index, such as `levels/Sam/Lava%20Maze.json`. */
export function createLevelUrl(maker: string, name: string): string {
    return `levels/${encodeURIComponent(maker)}/${encodeURIComponent(name)}.json`;
}
