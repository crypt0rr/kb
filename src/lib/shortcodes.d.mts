export type Shortcode = {
  start: number;
  end: number;
  line: number;
  name: string;
  args: string;
  attrs: Record<string, string>;
  target: string;
  problem: string;
};

export function findShortcodes(source: unknown): Shortcode[];
export function replaceShortcodes(source: unknown, replace: (shortcode: Shortcode) => string): string;
export function resourceDirectory(value: unknown): string;
export function listResourceFiles(pageDir: string, attrs?: Record<string, string>): string[];
export function isValidYoutubeId(value: unknown): boolean;
export function parseGistReference(value: unknown): { owner: string; gistId: string } | null;
