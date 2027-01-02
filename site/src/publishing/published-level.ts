/** Where the endpoint is, relative to the page. */
export const API_FOLDER = 'api/v1';

export interface PublishedLevel {
    readonly name: string;
    readonly maker: string;
    /** Relative to the URL of the index, and percent-encoded. */
    readonly url: string;
}

/** What the info file of a level holds. */
export interface LevelInfo {
    /** The SHA-256 of the exact bytes of the level file, as 64 lowercase hexadecimal characters. */
    readonly sha256: string;
}

/** A level as it is in the index. */
export interface IndexEntry extends PublishedLevel, LevelInfo {
    /** Relative to the URL of the index, and percent-encoded. */
    readonly infoUrl: string;
}

/** Gives the URL of a level for the index, such as `levels/Sam/Lava%20Maze.json`. */
export function createLevelUrl(maker: string, name: string): string {
    return `levels/${encodeURIComponent(maker)}/${encodeURIComponent(name)}.json`;
}

/** Gives the URL of an info file for the index, such as `info/Sam/Lava%20Maze.json`. */
export function createInfoUrl(maker: string, name: string): string {
    return `info/${encodeURIComponent(maker)}/${encodeURIComponent(name)}.json`;
}
