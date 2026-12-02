const SAFE_WORDS = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'pwd', 'echo', 'which', 'whoami', 'date', 'uname', 'file', 'stat', 'du', 'df',
  'tree', 'grep', 'rg', 'fd', 'sort', 'uniq', 'diff', 'cd', 'true', 'false', 'basename', 'dirname', 'realpath',
  'printf', 'id', 'hostname', 'nproc', 'test', 'type', 'cut', 'tr', 'column', 'nl', 'seq', 'sleep',
]);

const GIT_READ = new Set(['status', 'diff', 'log', 'show', 'rev-parse', 'ls-files', 'blame', 'describe', 'shortlog', 'ls-tree', 'cat-file', 'rev-list', 'grep', 'reflog']);
const GIT_FLAG_ONLY = new Set(['branch', 'remote', 'tag', 'stash']);
const GIT_FLAGS_OK = new Set(['-a', '-r', '-v', '-vv', '--list', '-l', '--show-current', '--verbose', 'list']);

export function splitCommand(command: string): string[] {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

function words(segment: string): string[] {
  return segment.split(/\s+/).filter((w) => w !== '');
}

function segmentSafe(segment: string): boolean {
  const parts = words(segment);
  const head = parts[0];
  if (!head) return true;
  const rest = parts.slice(1);
  if (rest.length === 1 && /^(--version|-v|-V|--help|-h)$/.test(rest[0]!) && /^[\w.+-]+$/.test(head)) return true;
  if (head === 'git') {
    const sub = rest.find((w) => !w.startsWith('-'));
    if (!sub) return false;
    if (GIT_READ.has(sub)) return true;
    if (GIT_FLAG_ONLY.has(sub)) {
      const args = rest.slice(rest.indexOf(sub) + 1);
      return args.every((a) => GIT_FLAGS_OK.has(a));
    }
    return false;
  }
  if (head === 'find') return !rest.some((a) => /^-(exec|execdir|ok|okdir|delete|fprint|fprintf|fls)$/.test(a));
  if (!SAFE_WORDS.has(head)) return false;
  if (head === 'sort' && rest.some((a) => a === '-o' || a.startsWith('--output'))) return false;
  if (head === 'fd' && rest.some((a) => a === '-x' || a === '-X' || a.startsWith('--exec'))) return false;
  if (head === 'rg' && rest.some((a) => a.startsWith('--pre'))) return false;
  if (head === 'tree' && rest.some((a) => a === '-o')) return false;
  return true;
}

export function isSafeCommand(command: string): boolean {
  if (/[<>`]|\$\(|\$\{|<\(/.test(command)) return false;
  const segments = splitCommand(command);
  if (segments.length === 0) return false;
  return segments.every(segmentSafe);
}

const TWO_WORD = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'docker', 'make', 'python', 'python3', 'node', 'pip', 'pip3', 'uv', 'deno', 'kubectl', 'gh', 'composer', 'dotnet']);

export function commandPrefix(segment: string): string {
  const parts = words(segment);
  const head = parts[0] ?? '';
  const second = parts[1];
  if (TWO_WORD.has(head) && second && !second.startsWith('-')) return `${head} ${second}`;
  return head;
}

export function commandPrefixes(command: string): string[] {
  return [...new Set(splitCommand(command).map(commandPrefix).filter((p) => p !== ''))];
}
