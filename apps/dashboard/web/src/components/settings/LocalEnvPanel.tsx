import { useState } from 'react'
import { CheckCircle2, Cpu, FolderLock, RefreshCw, User, XCircle } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { t } from '../../i18n'
import { AlertBanner, Badge, Button, FormField, KeyValueList, Panel, TextInput } from '../../design-system'
import type { ProviderSettingsState } from './useProviderSettings'

function EndpointHealthPanel({ state }: { state: ProviderSettingsState }) {
  const { lang, notify } = useLab()
  const { llamaCheck, checking } = state

  const statusBadge = !llamaCheck?.checked ? (
    <Badge tone="neutral">
      {llamaCheck?.remote ? t(lang, '원격 (탐색 안 함)', 'Remote (Not Probed)') : t(lang, '미확인 (수동 점검)', 'Not Checked')}
    </Badge>
  ) : llamaCheck.reachable ? (
    <Badge tone="verified" icon={<CheckCircle2 className="h-3 w-3" />}>
      {t(lang, '응답 정상', 'Reachable')}
    </Badge>
  ) : (
    <Badge tone="danger" icon={<XCircle className="h-3 w-3" />}>
      {t(lang, '연결되지 않음 (Mock 사용)', 'Unreachable (Mock default)')}
    </Badge>
  )

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Cpu aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
          <span>{t(lang, '엔드포인트 상태 확인 및 모델 탐색', 'Endpoint Health & Model Discovery')}</span>
        </span>
      }
      subtitle={t(
        lang,
        '수동 클릭 시에만 루프백 엔드포인트의 /v1/models를 1회 조회합니다. 원격 엔드포인트는 자동 탐색하지 않습니다.',
        'Probes GET /v1/models on loopback endpoints only when clicked. Remote endpoints are never probed automatically.',
      )}
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={checking}
          leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${checking ? 'motion-safe:animate-spin' : ''}`} />}
          onClick={() => void state.checkHealth()}
        >
          {t(lang, '연결 및 모델 확인', 'Check Health & Models')}
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-2 p-3">
          <span className="min-w-0 break-all ods-mono-data text-fg-secondary">{llamaCheck?.endpoint ?? state.form.endpointUrl}</span>
          {statusBadge}
        </div>

        {llamaCheck?.reason && <AlertBanner tone="attention">{llamaCheck.reason}</AlertBanner>}

        {llamaCheck?.models && llamaCheck.models.length > 0 && (
          <div className="space-y-1.5">
            <div className="ods-label-md text-fg-secondary">
              {t(lang, '탐색된 모델 (클릭하면 기본 모델에 입력)', 'Discovered Models (click to fill Default Model)')}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {llamaCheck.models.map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant="secondary"
                  className="max-w-full whitespace-normal! break-all font-mono"
                  onClick={() => {
                    state.setField('defaultModel', m)
                    notify('info', t(lang, `기본 모델 필드에 '${m}'을(를) 입력했습니다.`, `Filled default model: ${m}`))
                  }}
                >
                  {m}
                </Button>
              ))}
            </div>
          </div>
        )}

        <p className="ods-body-sm text-fg-muted">
          {t(
            lang,
            '로컬 모델은 운영자가 실행한 추론 서버에 제한된 입력만 전송하며, 비공개 연구 텍스트나 보류 데이터를 자동 전송하지 않습니다.',
            'Local inference sends only bounded inputs to your operator-run server; private notes and holdouts are excluded.',
          )}
        </p>
      </div>
    </Panel>
  )
}

function IdentityPanel() {
  const { lang, actor, setActor, notify } = useLab()
  const [actorInput, setActorInput] = useState(actor)
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <User aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-info-fg" />
          <span>{t(lang, '로컬 연구자 식별자 (Actor)', 'Local Investigator Identity')}</span>
        </span>
      }
      subtitle={t(lang, '대시보드에서 제출·승인·실행 시 감사 로그에 기록되는 이름입니다.', 'Recorded as the actor on every submission, gate decision and run.')}
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setActor(actorInput)
          notify('success', t(lang, '연구자 이름이 저장되었습니다.', 'Operator name updated.'))
        }}
      >
        <FormField label={t(lang, '연구자 이름', 'Operator name')} className="min-w-0 flex-1 basis-48">
          <TextInput id="settings-actor" className="font-mono" value={actorInput} onChange={(e) => setActorInput(e.target.value)} maxLength={120} />
        </FormField>
        <Button type="submit" variant="primary">
          {t(lang, '저장', 'Save')}
        </Button>
      </form>
    </Panel>
  )
}

function StoragePanel() {
  const { lang, lab } = useLab()
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <FolderLock aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-verified-fg" />
          <span>{t(lang, '개인 저장소 및 보안 경계', 'Private Storage & Security')}</span>
        </span>
      }
    >
      <KeyValueList
        columns={1}
        items={[
          {
            key: 'dir',
            label: t(lang, '데이터 디렉토리 (mode 0700)', 'Private Data Dir (0700)'),
            value: <span className="break-all">{lab?.data_dir ?? '—'}</span>,
            mono: true,
          },
          { key: 'schema', label: t(lang, 'SQLite 스키마 버전', 'SQLite Schema Version'), value: `v${lab?.schema_version ?? '—'}`, mono: true },
          {
            key: 'binding',
            label: t(lang, '바인딩 범위', 'Network Binding'),
            value: (
              <Badge tone="verified" className="max-w-full whitespace-normal! break-words">
                127.0.0.1 loopback + CSRF token
              </Badge>
            ),
          },
        ]}
      />
    </Panel>
  )
}

/** Endpoint health probe, operator identity and private storage boundaries. */
export function LocalEnvPanel({ state }: { state: ProviderSettingsState }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <EndpointHealthPanel state={state} />
      <div className="min-w-0 space-y-5">
        <IdentityPanel />
        <StoragePanel />
      </div>
    </div>
  )
}
