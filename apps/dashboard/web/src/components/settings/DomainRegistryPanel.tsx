import { useState } from 'react'
import { Plus, Shield } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { domainName, t } from '../../i18n'
import { Badge, Button, LinkButton, Panel } from '../../design-system'
import { CustomDomainModal } from '../CustomDomainModal'

const SECTION_LABEL = 'ods-caption uppercase tracking-wider text-fg-muted'
const WRAP_BADGE = 'max-w-full flex-wrap whitespace-normal! break-words'

export function DomainRegistryPanel() {
  const { lang, lab } = useLab()
  const [modalOpen, setModalOpen] = useState(false)
  const allDomains = lab?.domains ?? []
  const builtinDomains = lab?.domain_registry?.builtin ?? []
  const customDomains = lab?.domain_registry?.custom ?? []
  const builtinIds = builtinDomains.length > 0 ? builtinDomains.map((d) => d.id) : allDomains
  const builtinCount = builtinDomains.length || allDomains.length

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Shield aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-info-fg" />
          <span>
            {t(lang, `허용된 실증 연구 분야 레지스트리 (${allDomains.length})`, `Permitted Empirical Domain Registry (${allDomains.length})`)}
          </span>
        </span>
      }
      subtitle={t(lang, '고위험·미검토 분야는 코드 수준에서 차단됩니다.', 'Unreviewed or hazardous domains are blocked in the core store.')}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setModalOpen(true)}>
            {t(lang, '새 분야 등록', 'Register Domain')}
          </Button>
          <LinkButton to="/discover?tab=domains" size="sm" variant="outline">
            {t(lang, '분야 관리 열기 →', 'Manage Domains →')}
          </LinkButton>
        </div>
        <div className="space-y-1.5">
          <h3 className={SECTION_LABEL}>
            {t(lang, `기본 내장 분야 (${builtinCount})`, `Built-in Domains (${builtinCount})`)}
          </h3>
          <div className="flex flex-wrap gap-2">
            {builtinIds.map((d) => (
              <Badge key={d} tone="info" className={WRAP_BADGE}>
                <span>{domainName(d, lang, lab?.domain_registry)}</span>
                <span aria-hidden="true">·</span>
                <span className="break-all font-mono">{d}</span>
              </Badge>
            ))}
          </div>
        </div>

        {customDomains.length > 0 && (
          <div className="space-y-1.5 border-t border-border-subtle pt-3">
            <h3 className={SECTION_LABEL}>
              {t(lang, `등록된 사용자 분야 (${customDomains.length})`, `Registered Custom Domains (${customDomains.length})`)}
            </h3>
            <div className="flex flex-wrap gap-2">
              {customDomains.map((d) => (
                <Badge key={d.id} tone="verified" className={WRAP_BADGE}>
                  <span>{lang === 'ko' ? d.label_ko : d.label_en}</span>
                  <span aria-hidden="true">·</span>
                  <span className="break-all font-mono">
                    {d.id} (r{d.revision})
                  </span>
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>

      <CustomDomainModal open={modalOpen} onClose={() => setModalOpen(false)} onSaved={() => setModalOpen(false)} />
    </Panel>
  )
}
