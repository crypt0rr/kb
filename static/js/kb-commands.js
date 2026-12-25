// Finds the commands in a terminal transcript. Like kb-search.js this does not
// touch the DOM, so the rules can be tested in Node.

// Returns the commands of a block that starts with a prompt, without the prompts
// and the output, or null. When a command is not complete on its line, the result
// is null as well: the reader can still copy the whole block.
export function extractCommands(text) {
  const lines = String(text).split("\n");
  if (!lines[0].startsWith("$ ") && !startsWithRootPrompt(lines)) return null;

  const prompt = lines[0].slice(0, 2);
  const commands = [];
  let command = null;
  for (const line of lines) {
    if (command === null && !line.startsWith(prompt)) continue;
    // After a backslash, "> " is either the prompt of the next line or a redirect.
    if (command !== null && line.startsWith("> ")) return null;
    command = command === null ? line.slice(2) : `${command}\n${line}`;
    if (/(?:^|[^\\])(?:\\\\)*\\$/.test(line)) continue;
    if (needsMoreLines(command)) return null;
    commands.push(command);
    command = null;
  }
  return command === null ? commands.join("\n") : null;
}

// Whether a shell would wait for more lines: after an open quote, in a
// here-document, or after a pipe, an operator, a bracket or the start of a loop
// or condition. Those lines have no prompt, so they look like output.
function needsMoreLines(command) {
  const unquoted = command.replace(/\\[^]|'[^']*'|"(?:\\[^]|[^"\\])*"/g, "");
  return /['"]|(?:^|[^<])<<(?!<)|(?:\||&&|[{(]|[\s;](?:do|then|else))\s*$/.test(unquoted);
}

// Most blocks that start with "# " start with a comment. It is a root prompt when
// ./ or a command with an option or a network path follows, no other line starts
// with "# ", and the next line is output rather than a command: those start with
// a lowercase letter, a dot, a slash, a "$" or the name of a cmdlet.
function startsWithRootPrompt(lines) {
  return (
    /^# (?:\.\/\S|[a-z][\w.-]* (?:--?\w|\/\/))/.test(lines[0]) &&
    /^(?![A-Z]\w+-[A-Z])[^a-z./$]/.test(lines[1] ?? "") &&
    lines.filter((line) => line.startsWith("# ")).length === 1
  );
}
