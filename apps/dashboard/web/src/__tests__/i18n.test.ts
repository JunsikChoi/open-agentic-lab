import { afterEach, describe, expect, it } from 'vitest'
import { domainName, safeHttpsUrl, setDynamicDomainRegistry, shortHash, t } from '../i18n'
import type { DomainRegistry } from '../types'

const registry: DomainRegistry = {
  builtin: [
    {
      id: 'hydrology',
      label_en: 'Hydrology (registry)',
      label_ko: '수문학 (레지스트리)',
      description: '',
      default_query: '',
      arxiv_categories: [],
      kind: 'builtin',
    },
  ],
  custom: [
    {
      id: 'urban_heat',
      label_en: 'Urban Heat',
      label_ko: '',
      description: '',
      default_query: '',
      arxiv_categories: [],
      kind: 'custom',
      actor: 'tester',
      rationale: '',
      safety_attestation: true,
      revision: 1,
      sha256: 'a'.repeat(64),
      request_id: 'req-1',
      created_at: '2026-12-03T00:00:00Z',
    },
  ],
  presets: [],
}

afterEach(() => {
  setDynamicDomainRegistry(null)
})

describe('t', () => {
  it('selects the string for the active language', () => {
    expect(t('ko', '안녕', 'Hello')).toBe('안녕')
    expect(t('en', '안녕', 'Hello')).toBe('Hello')
  })
})

describe('shortHash', () => {
  it('returns an em dash for missing hashes', () => {
    expect(shortHash(null)).toBe('—')
    expect(shortHash(undefined)).toBe('—')
    expect(shortHash('')).toBe('—')
  })

  it('truncates long hashes with an ellipsis and keeps short ones', () => {
    expect(shortHash('0123456789abcdef')).toBe('0123456789…')
    expect(shortHash('0123456789abcdef', 4)).toBe('0123…')
    expect(shortHash('0123456789')).toBe('0123456789')
  })
})

describe('safeHttpsUrl', () => {
  it('accepts https URLs and normalises them', () => {
    expect(safeHttpsUrl('https://arxiv.org/abs/2401.00001')).toBe('https://arxiv.org/abs/2401.00001')
    expect(safeHttpsUrl('https://example.org')).toBe('https://example.org/')
  })

  it('rejects non-https schemes, malformed input and empty values', () => {
    expect(safeHttpsUrl('http://example.org')).toBeNull()
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpsUrl('data:text/html,<b>x</b>')).toBeNull()
    expect(safeHttpsUrl('not a url')).toBeNull()
    expect(safeHttpsUrl('')).toBeNull()
    expect(safeHttpsUrl(null)).toBeNull()
    expect(safeHttpsUrl(undefined)).toBeNull()
  })
})

describe('domainName', () => {
  it('uses static labels without a registry and humanises unknown ids', () => {
    expect(domainName('hydrology', 'ko')).toBe('수문학')
    expect(domainName('hydrology', 'en')).toBe('Hydrology')
    expect(domainName('solar_wind_events', 'en')).toBe('solar wind events')
  })

  it('prefers an explicitly passed registry', () => {
    expect(domainName('hydrology', 'en', registry)).toBe('Hydrology (registry)')
    expect(domainName('hydrology', 'ko', registry)).toBe('수문학 (레지스트리)')
  })

  it('falls back to the English label when a custom domain has no Korean label', () => {
    expect(domainName('urban_heat', 'ko', registry)).toBe('Urban Heat')
  })

  it('uses the dynamic registry set at runtime', () => {
    setDynamicDomainRegistry(registry)
    expect(domainName('urban_heat', 'en')).toBe('Urban Heat')
    setDynamicDomainRegistry(null)
    expect(domainName('urban_heat', 'en')).toBe('urban heat')
  })
})
