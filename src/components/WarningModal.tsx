import { ArrowRight, Eye, Heart, Loader2, MonitorUp, ShieldAlert, TriangleAlert } from 'lucide-react'
import { useI18n } from '../i18n/I18nContext'
import type { SessionSnapshot } from '../types/focus'

interface WarningModalProps {
  snapshot: SessionSnapshot
  onAcknowledge: () => void
  screenShareRequired?: boolean
  screenShareRequesting?: boolean
}

export function WarningModal({ snapshot, onAcknowledge, screenShareRequired = false, screenShareRequesting = false }: WarningModalProps) {
  const { t } = useI18n()
  const w = t.warning
  const reason = snapshot.lastViolation?.reason ?? 'GAZE_OFF_SCREEN'
  const requiresScreenShare = screenShareRequired || reason === 'SCREEN_SHARE_STOPPED'
  const baseContent = w.reasons[reason]
  const phoneSec = (snapshot.config.paperPhoneBufferMs / 1000).toFixed(1)
  const leftSeatSec = (snapshot.config.paperLeftSeatBufferMs / 1000).toFixed(1)
  const content = reason === 'PHONE_DETECTED'
    ? {
        ...baseContent,
        description: w.phoneDynamicDesc(phoneSec),
      }
    : reason === 'LEFT_SEAT' && snapshot.mode === 'PAPER_NO_PHONE'
      ? {
          ...baseContent,
          description: w.paperLeftDesc(leftSeatSec),
          suggestion: w.paperLeftSug,
        }
      : baseContent
  const warningCount = snapshot.warningCount
  const livesLeft = 3 - warningCount

  return (
    <div className="modal-backdrop z-40 flex items-center justify-center">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="warning-title"
        className="modal-card warning-border relative p-6 sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="modal-icon-badge warning">
            <TriangleAlert size={22} />
          </div>
          <div className="modal-tag warning">
            {w.strikeBadge(warningCount)}
          </div>
        </div>

        <h2 id="warning-title" className="mt-5 text-xl font-semibold tracking-tight text-[var(--text-primary)]">{content.title}</h2>
        <p className="mt-2.5 text-sm leading-6 text-[var(--text-secondary)]">{content.description}</p>

        <div className="modal-surface-box mt-5 flex items-start gap-3">
          <Eye className="mt-0.5 shrink-0 text-[var(--status-warning)]" size={16} />
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">{w.whatToDo}</div>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">{content.suggestion}</p>
          </div>
        </div>

        <div className="mt-6">
          <div className="mb-2.5 flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">{w.remainingLives}</span>
            <span className="numeric text-[var(--text-primary)]">
              {w.livesLeftNote(livesLeft)}
            </span>
          </div>
          <div className="warning-lives-row">
            {[0, 1, 2].map((index) => (
              <div key={index} className="warning-life-slot">
                <Heart
                  size={17}
                  className={index < snapshot.remainingLives ? 'heart-filled shrink-0' : 'heart-empty shrink-0'}
                />
                <span className={`warning-life-bar${index < snapshot.remainingLives ? ' filled' : ''}`} />
              </div>
            ))}
          </div>
        </div>

        {warningCount === 2 && (
          <div className="modal-alert-box mt-5 flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 shrink-0" size={16} />
            <span>{w.finalWarning}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onAcknowledge}
          autoFocus
          disabled={requiresScreenShare && screenShareRequesting}
          className="primary-cta warning-ack-btn mt-6"
        >
          {requiresScreenShare
            ? <>{screenShareRequesting ? <Loader2 size={16} className="animate-spin" /> : <MonitorUp size={16} />} {screenShareRequesting ? w.reqScreenShare : w.reauthAndResume}</>
            : <>{w.ackAndResume} <ArrowRight size={16} /></>}
        </button>
        <p className="mt-3 text-center text-[11px] text-[var(--text-secondary)]">
          {requiresScreenShare ? w.footerScreenShare : w.footerCooldown}
        </p>
      </div>
    </div>
  )
}
