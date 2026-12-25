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
export function expandShortcodes(
  source: unknown,
  render: (shortcode: Shortcode) => string
): { text: string; lines: number[] };
export function resourceDirectory(value: unknown): string;
export function listResourceFiles(pageDir: string, attrs?: Record<string, string>): string[];
export function isValidYoutubeId(value: unknown): boolean;
export function parseGistReference(value: unknown): { owner: string; gistId: string } | null;
