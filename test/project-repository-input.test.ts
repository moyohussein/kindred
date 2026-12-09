import { describe, expect, it } from 'vitest'
import { parseRepositoryInput } from '../src/worker/lib/projects-github'

describe('parseRepositoryInput', () => {
  it('accepts owner/repository', () => {
    expect(parseRepositoryInput('acme/kindred')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('accepts a full github.com URL', () => {
    expect(parseRepositoryInput('https://github.com/acme/kindred')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('accepts a trailing slash', () => {
    expect(parseRepositoryInput('https://github.com/acme/kindred/')).toEqual({ owner: 'acme', name: 'kindred' })
    expect(parseRepositoryInput('acme/kindred/')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('ignores a query string or fragment', () => {
    expect(parseRepositoryInput('https://github.com/acme/kindred?tab=readme')).toEqual({ owner: 'acme', name: 'kindred' })
    expect(parseRepositoryInput('https://github.com/acme/kindred#readme')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('accepts a .git clone URL', () => {
    expect(parseRepositoryInput('https://github.com/acme/kindred.git')).toEqual({ owner: 'acme', name: 'kindred' })
    expect(parseRepositoryInput('acme/kindred.git')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('accepts a URL without a scheme and with www', () => {
    expect(parseRepositoryInput('github.com/acme/kindred')).toEqual({ owner: 'acme', name: 'kindred' })
    expect(parseRepositoryInput('www.github.com/acme/kindred')).toEqual({ owner: 'acme', name: 'kindred' })
    expect(parseRepositoryInput('http://github.com/acme/kindred')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('trims surrounding whitespace', () => {
    expect(parseRepositoryInput('  https://github.com/acme/kindred  ')).toEqual({ owner: 'acme', name: 'kindred' })
  })

  it('rejects a repository sub-page', () => {
    expect(parseRepositoryInput('https://github.com/acme/kindred/issues/12')).toBeNull()
    expect(parseRepositoryInput('https://github.com/acme')).toBeNull()
  })

  it('rejects other hosts and junk', () => {
    expect(parseRepositoryInput('https://gitlab.com/acme/kindred')).toBeNull()
    expect(parseRepositoryInput('https://example.com/acme/kindred')).toBeNull()
    expect(parseRepositoryInput('not a repo')).toBeNull()
    expect(parseRepositoryInput('')).toBeNull()
  })

  it('rejects characters GitHub does not allow', () => {
    expect(parseRepositoryInput('acme/kind red')).toBeNull()
    expect(parseRepositoryInput('acme/kindred<script>')).toBeNull()
  })
})
