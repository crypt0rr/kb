import path from "node:path";
import { parseArgs } from "node:util";

/**
 * Parse command line options the same way for every maintenance script.
 *
 * `spec` maps an option name without dashes to `{ key, type, default }`, where
 * `type` is `string`, `path` (resolved against the working directory),
 * `positive`, `nonNegative`, or `flag`. Values may follow as `--name value` or
 * `--name=value`, and may contain `=`. Returns the values by `key`, and with
 * `positionals` also the remaining arguments as `paths`.
 */
export function parseOptions(argv, spec, { positionals = false } = {}) {
  const { tokens } = parseArgs({
    args: argv,
    strict: false,
    allowPositionals: true,
    tokens: true,
    options: Object.fromEntries(
      Object.entries(spec).map(([name, { type }]) => [
        name,
        { type: type === "flag" ? "boolean" : "string" }
      ])
    )
  });
  const options = Object.fromEntries(
    Object.values(spec).map((option) => [option.key, option.default])
  );
  if (positionals) options.paths = [];

  for (const token of tokens) {
    if (token.kind === "positional") {
      if (!positionals) throw new Error(`Unexpected argument ${token.value}`);
      options.paths.push(token.value);
    } else if (token.kind === "option") {
      const option = Object.hasOwn(spec, token.name) ? spec[token.name] : null;
      if (!option || !token.rawName.startsWith("--")) {
        throw new Error(`Unknown option ${token.rawName}`);
      }
      options[option.key] = readValue(token, option.type);
    }
  }

  return options;
}

function readValue({ rawName: flag, value }, type) {
  if (type === "flag") {
    if (value !== undefined) throw new Error(`${flag} does not take a value`);
    return true;
  }
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`);
  if (type === "path") return path.resolve(value);
  if (type === "string") return value;

  const minimum = type === "positive" ? 1 : 0;
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum) {
    throw new Error(
      `${flag} must be a ${type === "positive" ? "positive" : "non-negative"} integer`
    );
  }
  return number;
}
