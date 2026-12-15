import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  Focus,
  Globe2,
  Maximize2,
  MonitorOff,
  MonitorUp,
  RotateCcw,
  Smartphone,
  Target,
  Trophy,
  UserRoundX,
} from 'lucide-react'
import { useI18n } from '../i18n/I18nContext'
import type { SessionSnapshot, ViolationReason } from '../types/focus'

interface SummaryModalProps {
  snapshot: SessionSnapshot
  onRestart: () => void
}

const violationIcons: Record<ViolationReason, typeof Eye> = {
  PHONE_DETECTED: Smartphone,
  LEFT_SEAT: UserRoundX,
  HEAD_TURN: RotateCcw,
  HEAD_PITCH: Focus,
  GAZE_OFF_SCREEN: EyeOff,
  NON_WHITELIST_SITE: Globe2,
  SCREEN_SHARE_STOPPED: MonitorUp,
  EXIT_FULLSCREEN: Maximize2,
  WINDOW_BLUR: MonitorOff,
}

const allReasons: ViolationReason[] = [
  'PHONE_DETECTED',
  'LEFT_SEAT',
  'HEAD_TURN',
  'HEAD_PITCH',
  'GAZE_OFF_SCREEN',
  'NON_WHITELIST_SITE',
  'SCREEN_SHARE_STOPPED',
  'EXIT_FULLSCREEN',
  'WINDOW_BLUR',
]

export function SummaryModal({ snapshot, onRestart }: SummaryModalProps) {
  const { t } = useI18n()
  const sm = t.summary
  const accountedFocusMs = snapshot.stats.focusedMs + snapshot.stats.distractedMs
  const focusRate = Math.round(snapshot.effectiveFocusRate * 100)
  const isPaperMode = snapshot.mode === 'PAPER_NO_PHONE'
  const isWebMode = snapshot.mode === 'WEB_LOCKIN'
  const isAncientMode = snapshot.mode === 'ANCIENT_STUDY'
  const visibleReasons = isAncientMode
    ? allReasons.filter((reason) => ['PHONE_DETECTED', 'LEFT_SEAT', 'EXIT_FULLSCREEN', 'WINDOW_BLUR'].includes(reason))
    : isPaperMode
      ? allReasons.filter((reason) => reason === 'PHONE_DETECTED' || reason === 'LEFT_SEAT')
      : isWebMode
        ? allReasons.filter((reason) => reason === 'NON_WHITELIST_SITE' || reason === 'SCREEN_SHARE_STOPPED')
        : allReasons.filter((reason) => {
            if (reason === 'PHONE_DETECTED') {
              return snapshot.config.gazePhoneBanEnabled || (snapshot.stats.violationCounts.PHONE_DETECTED ?? 0) > 0
            }
            return !['NON_WHITELIST_SITE', 'SCREEN_SHARE_STOPPED', 'EXIT_FULLSCREEN', 'WINDOW_BLUR'].includes(reason)
          })

  return (
    <div className="modal-backdrop flex">
      <main className="modal-card">
        <section className="border-b border-[var(--border-hairline)] px-6 py-8 text-center sm:px-10">
          <div className="modal-icon-badge mx-auto">
            {snapshot.completedNaturally ? <Trophy size={24} /> : <CheckCircle2 size={24} />}
          </div>
          <div className="mt-4 font-mono text-[11px] font-semibold tracking-[0.2em] text-[var(--text-secondary)]">{sm.eyebrow}</div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {snapshot.completedNaturally ? sm.titleNatural : isAncientMode ? sm.titleAncientAbort : sm.titleEnded}
          </h2>
          <p className="mt-2.5 text-sm text-[var(--text-secondary)]">
            {snapshot.completedNaturally ? sm.subNatural : sm.subEnded}
          </p>
        </section>

        <section className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4 sm:p-7">
          <div className="stat-card">
            <Clock3 size={16} className="text-[var(--text-secondary)]" />
            <div className="stat-value">{sm.formatDuration(accountedFocusMs)}</div>
            <div className="stat-label">{sm.totalFocused}</div>
          </div>
          <div className="stat-card">
            <Target size={16} className="text-[var(--text-secondary)]" />
            <div className="stat-value">{focusRate}<span className="text-sm text-[var(--text-secondary)]">%</span></div>
            <div className="stat-label">{sm.focusRate}</div>
          </div>
          <div className="stat-card">
            <Eye size={16} className="text-[var(--status-warning)]" />
            <div className="stat-value">{snapshot.stats.totalViolations}</div>
            <div className="stat-label">{sm.totalStrikes}</div>
          </div>
          <div className="stat-card">
            <Activity size={16} className="text-[var(--status-error)]" />
            <div className="stat-value">{snapshot.stats.squatsCompleted}</div>
            <div className="stat-label">{sm.squatsDone}</div>
          </div>
        </section>

        <section className="grid gap-5 px-5 pb-6 sm:grid-cols-[1.15fr_0.85fr] sm:px-7 sm:pb-7">
          <div className="modal-surface-box p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{sm.breakdownTitle}</h3>
              <span className="text-[11px] text-[var(--text-secondary)]">{sm.breakdownSub}</span>
            </div>
            <div className="space-y-2">
              {visibleReasons.map((reason) => {
                const Icon = violationIcons[reason]
                const count = snapshot.stats.violationCounts[reason] ?? 0
                return (
                  <div key={reason} className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
                    <span className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                      <Icon size={14} /> {sm.violations[reason]}
                    </span>
                    <span className={`font-mono text-sm ${count > 0 ? 'font-semibold text-[var(--status-warning)]' : 'text-[var(--text-secondary)]'}`}>
                      {count}
                    </span>
                  </div>
                )
              })}
              {isPaperMode && (
                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[11px] text-[var(--text-secondary)]">
                  {sm.paperNote}
                </div>
              )}
              {isAncientMode && (
                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[11px] text-[var(--text-secondary)]">
                  {sm.ancientNote}
                </div>
              )}
              {isWebMode && (
                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[11px] text-[var(--text-secondary)]">
                  {sm.webNote}
                </div>
              )}
            </div>
          </div>

          <div className="modal-surface-box flex flex-col p-5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{sm.unlockLogTitle}</h3>
            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"><Activity size={14} /> {sm.squatUnlocks}</div>
                <div className="mt-2 font-mono text-lg font-semibold text-[var(--text-primary)]">{sm.repsUnit(snapshot.stats.squatsCompleted)}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"><Eye size={14} /> {sm.eyeUnlocks}</div>
                <div className="mt-2 font-mono text-lg font-semibold text-[var(--text-primary)]">{sm.sessionsUnit(snapshot.stats.eyeExerciseSessionsCompleted)}</div>
                <div className="mt-1 font-mono text-[11px] text-[var(--text-secondary)]">{sm.totalEyeRest(snapshot.stats.eyeExerciseSeconds)}</div>
              </div>
            </div>
            <div className="mt-auto pt-4 font-mono text-xs leading-5 text-[var(--text-secondary)]">
              {sm.planned(snapshot.config.durationMinutes)}
              {snapshot.config.breaksEnabled
                ? sm.breaksOn(snapshot.config.breakDurationMinutes, snapshot.config.breakIntervalMinutes)
                : sm.breaksOff}
            </div>
          </div>
        </section>

        <section className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:px-7">
          <button
            type="button"
            onClick={onRestart}
            className="primary-cta group"
          >
            <RotateCcw size={16} /> {sm.restartBtn}
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
          </button>
          <p className="mt-3 text-center text-[11px] text-[var(--text-secondary)]">{sm.footerNote}</p>
        </section>
      </main>
    </div>
  )
}
