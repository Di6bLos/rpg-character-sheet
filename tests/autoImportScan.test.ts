import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { scanExports } from 'unimport'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIRS = ['utils', 'composables', 'stores']

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
    .map((e) => join(e.parentPath, e.name).slice(ROOT.length))
}

function realExports(file: string): Set<string> {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const names = new Set<string>()
  const exported = (n: ts.Node) =>
    ts.canHaveModifiers(n) &&
    !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  for (const s of src.statements) {
    if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause))
      for (const e of s.exportClause.elements) names.add(e.name.text)
    if (!exported(s)) continue
    if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) names.add(d.name.text)
      }
    else if ('name' in s && s.name && ts.isIdentifier(s.name as ts.Node))
      names.add((s.name as ts.Identifier).text)
  }
  return names
}

describe('the auto-import scanner reads only real exports', () => {
  const files = DIRS.flatMap(sources)

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(50)
  })

  it.each(files)('%s', async (rel) => {
    const file = join(ROOT, rel)
    const real = realExports(file)
    const scanned = (await scanExports(file, false)).map((e) => e.name)
    expect(scanned.filter((n) => n !== 'default' && !real.has(n))).toEqual([])
  })
})
