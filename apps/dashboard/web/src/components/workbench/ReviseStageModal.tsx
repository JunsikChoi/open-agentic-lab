import { useState } from 'react'
import type { FormEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import type { Lang, ProjectWorkbench } from '../../types'
import { stageName, t } from '../../i18n'
import { Button, FormField, Modal, Select, TextArea } from '../../design-system'

interface ReviseProps {
  wb: ProjectWorkbench
  lang: Lang
  busy: boolean
  initialTarget: string
  onClose: () => void
  onRevise: (stage: string, reason: string, question: string) => Promise<boolean>
}

/** Mounted per opening so the target stage always starts from the current stage. */
function ReviseForm({ wb, lang, busy, initialTarget, onClose, onRevise }: ReviseProps) {
  const { project, stages } = wb
  const [target, setTarget] = useState(initialTarget)
  const [reason, setReason] = useState('')
  const [question, setQuestion] = useState('')
  const currentIndex = stages.find((x) => x.id === project.stage)?.index ?? 8
  const options = stages.filter((s) => s.id !== 'ready' && s.index <= currentIndex)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (await onRevise(target, reason, question)) onClose()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormField label={t(lang, '재개할 단계', 'Stage to Reopen')}>
        <Select value={target} onChange={(e) => setTarget(e.target.value)}>
          {options.map((s) => (
            <option key={s.id} value={s.id}>{s.gate} · {stageName(s.id, lang)}</option>
          ))}
        </Select>
      </FormField>
      {target === 'literature' && (
        <FormField label={t(lang, '변경할 연구 질문 (선택)', 'Revised Research Question (Optional)')}>
          <TextArea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={project.question} />
        </FormField>
      )}
      <FormField required label={t(lang, '재개 사유 (필수)', 'Reason for Reopening (Required)')}>
        <TextArea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>{t(lang, '취소', 'Cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy} leftIcon={<RotateCcw className="h-4 w-4" />}>
          {t(lang, '단계 재개 실행', 'Reopen Stage')}
        </Button>
      </div>
    </form>
  )
}

export function ReviseStageModal({ open, ...props }: ReviseProps & { open: boolean }) {
  const { lang, onClose } = props
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeLabel={t(lang, '닫기', 'Close')}
      title={t(lang, '이전 단계 재개 및 수정 (Revise)', 'Reopen Earlier Stage')}
      subtitle={t(
        lang,
        '재개된 단계 및 이후 단계의 기존 승인은 삭제되지 않고 과거 이력으로 전환됩니다.',
        'Existing approvals at and after the reopened stage become historical records without overwriting history.',
      )}
    >
      {open && <ReviseForm {...props} />}
    </Modal>
  )
}
