import { relative, resolve, sep } from 'node:path'

/**
 * Why a script must not wipe `out` before writing into it, or '' when it may: only a folder
 * inside the checkout's `.local/` (gitignored) is safe, so a mistyped argument like `.` can't
 * delete the repo.
 */
export function safeOutDir(out: string, root: string): string {
  const rel = relative(resolve(root, '.local'), resolve(root, out))
  if (rel && !rel.startsWith('..') && !rel.startsWith(sep) && rel !== '.') return ''
  return `Refusing to clear ${resolve(root, out)}: the output folder must be inside .local/.`
}
