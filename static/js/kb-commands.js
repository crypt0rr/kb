// Finds the commands in a terminal transcript. Like kb-search.js this does not
// touch the DOM, so the rules can be tested in Node.

// Returns the commands of a block that starts with a prompt, without the prompts
// and the output, or null. When it is not clear what the command is, the result
// is null as well: the reader can still copy the whole block.
export function extractCommands(text) {
  const lines = String(text).split("\n");
  if (!lines[0].startsWith("$ ") && !startsWithRootPrompt(lines)) return null;

  const prompt = lines[0].slice(0, 2);
  const commands = [];
  let continues = false;
  for (const line of lines) {
    if (!continues && !line.startsWith(prompt)) continue;
    // The body of a here-document has no prompt, and "> " after a backslash is
    // either the prompt of the next line or a redirect.
    if (/(?:^|[^<])<<-?\s*["'\\]?\w/.test(line) || (continues && line.startsWith("> "))) return null;
    commands.push(continues ? line : line.slice(2));
    continues = /(?:^|[^\\])(?:\\\\)*\\$/.test(line);
  }
  return commands.join("\n");
}

// Most blocks that start with "# " start with a comment. It is a root prompt when
// ./ or a command with an option or a network path follows, no other line starts
// with "# ", and the next line is output rather than a command: those start with
// a lowercase letter, a dot or a slash.
function startsWithRootPrompt(lines) {
  return (
    /^# (?:\.\/\S|[a-z][\w.-]* (?:--?\w|\/\/))/.test(lines[0]) &&
    /^[^a-z./]/.test(lines[1] ?? "") &&
    lines.filter((line) => line.startsWith("# ")).length === 1
  );
}
