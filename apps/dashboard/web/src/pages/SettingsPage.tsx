import { useState } from 'react'
import { CheckCircle2, Cpu, FolderLock, RefreshCw, Shield, User, XCircle } from 'lucide-react'
import { fetchLab } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, t } from '../i18n'
import { Badge, Panel } from '../components/ui'

export function SettingsPage() {
  const { lang, lab, actor, setActor, notify } = useLab()
  const [actorInput, setActorInput] = useState(actor)
  const [llamaCheck, setLlamaCheck] = useState(lab?.llama_server ?? null)
  const [checking, setChecking] = useState(false)

  const checkLlama = async () => {
    setChecking(true)
    try {
      const updated = await fetchLab(true)
      setLlamaCheck(updated.llama_server)
    } catch (err: any) {
      notify('error', err?.message ?? 'Probe failed')
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {t(lang, '로컬 연구소 환경', 'Local Lab Configuration')}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t(lang, '연구소 설정 및 상태', 'Settings & Operational Status')}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t(
            lang,
            '개인 저장소 위치, 허용 연구 분야, 로컬 추론 서버 연결 상태 및 감사 기록자 이름을 확인합니다.',
            'Inspect private storage boundaries, permitted research domains, local llama.cpp status and investigator identity.',
          )}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Operator Identity */}
        <Panel
          title={
            <span className="flex items-center gap-2">
              <User className="h-4 w-4 text-blue-500" />
              <span>{t(lang, '로컬 연구자 식별자 (Actor)', 'Local Investigator Identity')}</span>
            </span>
          }
          subtitle={t(lang, '대시보드에서 제출·승인·실행 시 감사 로그에 기록되는 이름입니다.', 'Recorded as the actor on every submission, gate decision and run.')}
        >
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setActor(actorInput)
              notify('success', t(lang, '연구자 이름이 저장되었습니다.', 'Operator name updated.'))
            }}
          >
            <input
              value={actorInput}
              onChange={(e) => setActorInput(e.target.value)}
              maxLength={120}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              {t(lang, '저장', 'Save')}
            </button>
          </form>
        </Panel>

        {/* Local Storage & Security Boundaries */}
        <Panel
          title={
            <span className="flex items-center gap-2">
              <FolderLock className="h-4 w-4 text-emerald-500" />
              <span>{t(lang, '개인 저장소 및 보안 경계', 'Private Storage & Security')}</span>
            </span>
          }
        >
          <dl className="space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="shrink-0 text-slate-500">{t(lang, '데이터 디렉토리 (mode 0700)', 'Private Data Dir (0700)')}</dt>
              <dd className="min-w-0 max-w-full truncate font-mono font-medium text-slate-900 dark:text-slate-100" title={lab?.data_dir ?? ''}>
                {lab?.data_dir ?? '—'}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-slate-500">{t(lang, 'SQLite 스키마 버전', 'SQLite Schema Version')}</dt>
              <dd className="font-mono font-semibold">v{lab?.schema_version ?? '—'}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-slate-500">{t(lang, '바인딩 범위', 'Network Binding')}</dt>
              <dd>
                <Badge tone="verified">127.0.0.1 loopback + CSRF token</Badge>
              </dd>
            </div>
          </dl>
        </Panel>

        {/* Local llama.cpp Server Probe */}
        <Panel
          title={
            <span className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-violet-500" />
              <span>{t(lang, '선택적 로컬 llama.cpp 서버', 'Optional Local llama.cpp Server')}</span>
            </span>
          }
          subtitle={t(lang, '명시적 확인 전까지 외부나 로컬 포트를 자동 호출하지 않습니다.', 'Never probed automatically; click below to test 127.0.0.1:8080/health.')}
          action={
            <button
              type="button"
              disabled={checking}
              onClick={checkLlama}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{t(lang, '연결 확인', 'Check Health')}</span>
            </button>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
              <span className="font-mono text-slate-600 dark:text-slate-300">
                {llamaCheck?.endpoint ?? 'http://127.0.0.1:8080'}
              </span>
              {!llamaCheck?.checked ? (
                <Badge tone="neutral">{t(lang, '미확인 (수동 점검)', 'Not Checked')}</Badge>
              ) : llamaCheck.reachable ? (
                <Badge tone="verified">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{t(lang, '응답 정상', 'Reachable')}</span>
                </Badge>
              ) : (
                <Badge tone="danger">
                  <XCircle className="h-3 w-3" />
                  <span>{t(lang, '연결되지 않음 (Mock 사용)', 'Unreachable (Mock default)')}</span>
                </Badge>
              )}
            </div>
            <p className="text-slate-500">
              {t(
                lang,
                '로컬 모델은 운영자가 직접 실행한 llama-server에 공개 후보 메타데이터만 제한 전송하며, 비공개 연구 텍스트나 보류 데이터를 전송하지 않습니다.',
                'Local inference sends only bounded public catalogue fields to your operator-run llama-server; private research text and holdouts are excluded.',
              )}
            </p>
          </div>
        </Panel>

        {/* Permitted Domains */}
        <Panel
          title={
            <span className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-blue-500" />
              <span>{t(lang, '허용된 실증 연구 범위', 'Permitted Empirical Scope')}</span>
            </span>
          }
          subtitle={t(lang, '고위험·미검토 분야는 코드 수준에서 차단됩니다.', 'Unreviewed or hazardous domains are blocked in the core store.')}
        >
          <div className="flex flex-wrap gap-2">
            {(lab?.domains ?? []).map((d) => (
              <Badge key={d} tone="info" className="max-w-full whitespace-normal break-words">
                {domainName(d, lang)} · <span className="font-mono text-[10px] opacity-80">{d}</span>
              </Badge>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  )
}
