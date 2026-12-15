import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  BookmarkCheck,
  ChevronDown,
  Clock3,
  Eye,
  Heart,
  LockKeyhole,
  PictureInPicture2,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { useI18n } from '../i18n/I18nContext'
import type { FocusMode } from '../types/focus'

interface WelcomePanelProps {
  lastUsedMode: FocusMode | null
  onSelectMode: (mode: FocusMode) => void
}

const MODE_ORDER: FocusMode[] = ['GAZE_LOCK', 'PAPER_NO_PHONE', 'WEB_LOCKIN', 'ANCIENT_STUDY']

function renderOpticalText(text: string) {
  const hasTrailingPeriod = text.endsWith('。')
  const body = hasTrailingPeriod ? text.slice(0, -1) : text
  const parts = body.split('，')

  return (
    <>
      {parts.map((part, idx) => (
        <span key={idx}>
          {part}
          {idx < parts.length - 1 && <span className="zh-mid-punct">，</span>}
        </span>
      ))}
      {hasTrailingPeriod && <span className="zh-end-punct">。</span>}
    </>
  )
}

function ModeVisualPlate({ mode }: { mode: FocusMode }) {
  if (mode === 'GAZE_LOCK') {
    return (
      <div className="apple-plate apple-plate-gaze" aria-hidden="true">
        <span className="plate-corner tl" />
        <span className="plate-corner tr" />
        <span className="plate-corner bl" />
        <span className="plate-corner br" />
        <div className="plate-reticle">
          <div className="plate-reticle-ring">
            <Eye size={20} />
          </div>
          <span className="plate-mono">ΔPitch 0.0° · ΔYaw 0.0°</span>
        </div>
      </div>
    )
  }

  if (mode === 'PAPER_NO_PHONE') {
    return (
      <div className="apple-plate apple-plate-paper" aria-hidden="true">
        <div className="plate-desk-horizon" />
        <div className="plate-phone-badge">
          <Smartphone size={18} />
          <span className="plate-slash" />
        </div>
        <span className="plate-mono">YOLO11n · 0.35</span>
      </div>
    )
  }

  if (mode === 'WEB_LOCKIN') {
    return (
      <div className="apple-plate apple-plate-web" aria-hidden="true">
        <div className="plate-browser-frame">
          <div className="plate-browser-strip">
            <span className="plate-tab active" />
            <span className="plate-tab" />
            <span className="plate-tab" />
            <span className="plate-strip-badge">TOP 14% OCR</span>
          </div>
          <div className="plate-browser-body">
            <span className="plate-mono">ALLOWLIST · 1.5s AUDIT</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="apple-plate apple-plate-ancient" aria-hidden="true">
      <div className="plate-lock-ring">
        <LockKeyhole size={18} />
      </div>
      <span className="plate-mono">FULLSCREEN · ESC LOCKED</span>
    </div>
  )
}

function MechanicStageVisual({ id, eyebrow, headline, stat, sub }: {
  id: string
  eyebrow: string
  headline: string
  stat: string
  sub: string
}) {
  return (
    <div className="apple-stage-card">
      <div className="apple-stage-meta">
        <span className="apple-eyebrow">{eyebrow}</span>
        <h3 className="apple-stage-headline">{headline}</h3>
      </div>

      <div className="apple-stage-visual" aria-hidden="true">
        {id === 'LIVES' && (
          <div className="stage-mockup">
            <div className="stage-hearts-row">
              <Heart size={20} fill="currentColor" />
              <Heart size={20} fill="currentColor" />
              <Heart size={20} fill="currentColor" />
            </div>
            <div className="stage-buffer-track">
              <div className="stage-buffer-fill" />
            </div>
            <div className="stage-caption-mono">BUFFER 0.4s / 3.0s · SIREN ARMED</div>
          </div>
        )}

        {id === 'UNLOCK' && (
          <div className="stage-mockup">
            <div className="stage-unlock-pills">
              <span className="stage-pill active">
                <Activity size={13} /> Squat 8 / 10
              </span>
              <span className="stage-pill">
                <Eye size={13} /> Eye Rest
              </span>
            </div>
            <div className="stage-progress-ring">
              <span>80%</span>
            </div>
            <div className="stage-caption-mono">POSE LANDMARKER · ON-DEVICE</div>
          </div>
        )}

        {id === 'PIP' && (
          <div className="stage-mockup">
            <div className="stage-pip-window">
              <div className="stage-pip-top">
                <span>LOCKIN · PIP</span>
                <PictureInPicture2 size={13} />
              </div>
              <div className="stage-pip-time">24:18</div>
              <div className="stage-pip-foot">
                <span>♥♥♥</span>
                <span>FOCUSING</span>
              </div>
            </div>
          </div>
        )}

        {id === 'WORKFLOW' && (
          <div className="stage-mockup">
            <div className="stage-summary-grid">
              <div className="stage-summary-cell">
                <span className="stage-cell-label">FOCUS RATE</span>
                <span className="stage-cell-val">96%</span>
              </div>
              <div className="stage-summary-cell">
                <span className="stage-cell-label">BREAK CYCLE</span>
                <span className="stage-cell-val">40 / 5m</span>
              </div>
            </div>
            <div className="stage-caption-mono">
              <Clock3 size={12} /> LOCALSTORAGE · EN / 中 · DARK / LIGHT
            </div>
          </div>
        )}
      </div>

      <div className="apple-stage-footer">
        <div className="apple-stage-stat">{stat}</div>
        <div className="apple-stage-sub">{sub}</div>
      </div>
    </div>
  )
}

export function WelcomePanel({ lastUsedMode, onSelectMode }: WelcomePanelProps) {
  const { t } = useI18n()
  const w = t.welcome
  const targetMode: FocusMode = lastUsedMode ?? 'GAZE_LOCK'
  const lastModeTitle = lastUsedMode ? t.nav.modes[lastUsedMode] : ''
  const [activeMechanicIndex, setActiveMechanicIndex] = useState(0)
  const activeMechanic = w.mechanics[activeMechanicIndex] ?? w.mechanics[0]

  const scrollToModes = () => {
    document.getElementById('welcome-modes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <main className="apple-welcome">
      <section className="apple-band apple-band-hero">
        <div className="apple-container apple-hero-inner">
          <div className="apple-hero-eyebrow">
            <ShieldCheck size={13} />
            <span>{w.eyebrow}</span>
          </div>
          <h1 className="apple-hero-title">{renderOpticalText(w.title)}</h1>
          <p className="apple-hero-subtitle">{renderOpticalText(w.subtitle)}</p>

          <div className="apple-hero-actions">
            <button
              type="button"
              onClick={() => onSelectMode(targetMode)}
              className="apple-pill-primary"
            >
              <span>{lastUsedMode ? w.primaryCtaSaved(lastModeTitle) : w.primaryCtaFirst}</span>
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              onClick={scrollToModes}
              className="apple-pill-secondary"
            >
              <span>{w.secondaryCta}</span>
            </button>
          </div>

          <p className="apple-resume-caption">
            <BookmarkCheck size={14} />
            <span>{renderOpticalText(lastUsedMode ? w.resumeNoteSaved(lastModeTitle) : w.resumeNoteFirst)}</span>
          </p>

          <div className="apple-hero-stage" aria-hidden="true">
            <div className="apple-stage-topbar">
              <span className="apple-stage-dot-label">
                <span className="status-dot" />
                {w.heroStage.engine}
              </span>
              <span className="apple-stage-chip">{w.heroStage.zeroUpload}</span>
            </div>
            <div className="apple-stage-center">
              <div className="apple-stage-timer">{w.heroStage.timer}</div>
              <div className="apple-stage-pills">
                <span className="apple-hud-pill">{w.heroStage.lives}</span>
                <span className="apple-hud-pill">{w.heroStage.posture}</span>
                <span className="apple-hud-pill">{w.heroStage.pip}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="welcome-modes" className="apple-band apple-band-alt">
        <div className="apple-container">
          <div className="apple-section-header">
            <div>
              <div className="apple-eyebrow">{w.modesEyebrow}</div>
              <h2 className="apple-section-title">{w.modesTitle}</h2>
            </div>
            <span className="apple-header-hint">{w.modesHint}</span>
          </div>

          <div className="apple-modes-grid">
            {MODE_ORDER.map((modeId, index) => {
              const modeCopy = w.modes[modeId]
              const isLastUsed = lastUsedMode === modeId
              return (
                <button
                  key={modeId}
                  type="button"
                  onClick={() => onSelectMode(modeId)}
                  className={`apple-mode-card${isLastUsed ? ' is-last-used' : ''}`}
                >
                  <ModeVisualPlate mode={modeId} />

                  <div className="apple-mode-meta-row">
                    <span className="apple-mode-tag">{modeCopy.tag}</span>
                    {isLastUsed && <span className="apple-last-pill">{w.lastUsedTag}</span>}
                  </div>

                  <div className="apple-mode-title-row">
                    <kbd className="keycap">{index + 1}</kbd>
                    <h3 className="apple-mode-title">{modeCopy.title}</h3>
                  </div>

                  <p className="apple-mode-summary">{modeCopy.summary}</p>

                  <div className="apple-mode-footer">
                    <span className="apple-mode-perm">{modeCopy.meta}</span>
                    <span className="apple-mode-link">
                      <span>{w.enterModeBtn}</span>
                      <ArrowRight size={14} />
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      <section className="apple-band">
        <div className="apple-container">
          <div className="apple-section-header">
            <div>
              <div className="apple-eyebrow">{w.mechanicsEyebrow}</div>
              <h2 className="apple-section-title">{w.mechanicsTitle}</h2>
            </div>
          </div>

          <div className="apple-accordion-layout">
            <div className="apple-accordion">
              {w.mechanics.map((item, index) => {
                const expanded = index === activeMechanicIndex
                return (
                  <div key={item.id} className={`apple-accordion-row${expanded ? ' expanded' : ''}`}>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setActiveMechanicIndex(index)}
                      className="apple-accordion-trigger"
                    >
                      <span>{item.title}</span>
                      <ChevronDown size={18} className="apple-accordion-chevron" />
                    </button>
                    {expanded && (
                      <div className="apple-accordion-body">
                        <p>{item.desc}</p>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {activeMechanic && (
              <MechanicStageVisual
                id={activeMechanic.id}
                eyebrow={activeMechanic.stageEyebrow}
                headline={activeMechanic.stageHeadline}
                stat={activeMechanic.stageStat}
                sub={activeMechanic.stageSub}
              />
            )}
          </div>
        </div>
      </section>

      <section className="apple-band apple-band-alt">
        <div className="apple-container">
          <div className="apple-section-header">
            <div>
              <div className="apple-eyebrow">{w.bentoEyebrow}</div>
              <h2 className="apple-section-title">{w.bentoTitle}</h2>
            </div>
          </div>

          <div className="apple-bento-grid">
            <article className="apple-bento-card">
              <div>
                <div className="apple-eyebrow">{w.bentoCards.privacyEyebrow}</div>
                <h3 className="apple-bento-title">{w.bentoCards.privacyTitle}</h3>
                <p className="apple-bento-desc">{w.bentoCards.privacyDesc}</p>
              </div>
              <div className="apple-bento-metric">
                <div className="apple-bento-stat">{w.bentoCards.privacyStat}</div>
                <div className="apple-bento-stat-label">{w.bentoCards.privacyStatLabel}</div>
              </div>
            </article>

            <article className="apple-bento-card">
              <div>
                <div className="apple-eyebrow">{w.bentoCards.continuityEyebrow}</div>
                <h3 className="apple-bento-title">{w.bentoCards.continuityTitle}</h3>
                <p className="apple-bento-desc">{w.bentoCards.continuityDesc}</p>
              </div>
              <div className="apple-bento-metric">
                <div className="apple-bento-stat">
                  {lastUsedMode
                    ? w.bentoCards.continuityStatSaved(lastModeTitle)
                    : w.bentoCards.continuityStatDefault}
                </div>
                <div className="apple-bento-stat-label">{w.bentoCards.continuityStatLabel}</div>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="apple-band apple-band-closing">
        <div className="apple-container apple-closing-inner">
          <h2 className="apple-closing-title">{renderOpticalText(w.closingTitle)}</h2>
          <p className="apple-closing-subtitle">{renderOpticalText(w.closingSubtitle)}</p>
          <button
            type="button"
            onClick={() => onSelectMode(targetMode)}
            className="apple-pill-primary"
          >
            <span>{lastUsedMode ? w.primaryCtaSaved(lastModeTitle) : w.primaryCtaFirst}</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </main>
  )
}
