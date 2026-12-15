import { useEffect, useState } from 'react'
import { Languages, LayoutGrid, Moon, Sun } from 'lucide-react'
import { useI18n } from '../i18n/I18nContext'
import type { FocusMode } from '../types/focus'

interface ModeNavbarProps {
  activeMode: FocusMode
  showWelcome: boolean
  sessionActive: boolean
  onOpenWelcome: () => void
  onSelectMode: (mode: FocusMode) => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
}

const modeIds: FocusMode[] = ['GAZE_LOCK', 'PAPER_NO_PHONE', 'WEB_LOCKIN', 'ANCIENT_STUDY']

function formatClock(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function ModeNavbar({ activeMode, showWelcome, sessionActive, onOpenWelcome, onSelectMode, theme, onToggleTheme }: ModeNavbarProps) {
  const { t, toggleLang } = useI18n()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const handleModeShortcut = (event: KeyboardEvent) => {
      if (sessionActive || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const modeIndex = Number(event.key) - 1
      const modeId = modeIds[modeIndex]
      if (!modeId) return
      event.preventDefault()
      onSelectMode(modeId)
    }
    window.addEventListener('keydown', handleModeShortcut)
    return () => window.removeEventListener('keydown', handleModeShortcut)
  }, [onSelectMode, sessionActive])

  return (
    <header className="top-bar">
      <div className="brand" aria-label="LockIn">
        <div>
          <div className="brand-title">
            <span>LockIn</span>
          </div>
          <p className="brand-subtitle">{t.nav.subtitle}</p>
        </div>
      </div>

      <nav aria-label={t.nav.modesAria} className="mode-switcher">
        <button
          type="button"
          disabled={sessionActive}
          onClick={onOpenWelcome}
          aria-current={showWelcome ? 'page' : undefined}
          aria-label={t.nav.welcomeAria}
          title={sessionActive ? t.nav.switchLockedTitle : t.nav.welcomeHint}
          className={`mode-option${showWelcome ? ' active' : ''}`}
        >
          <LayoutGrid size={13} />
          <span>{t.nav.welcome}</span>
        </button>
        <span className="mode-divider" aria-hidden="true" />
        {modeIds.map((modeId, index) => {
          const active = !showWelcome && activeMode === modeId
          const title = t.nav.modes[modeId]
          return (
            <button
              key={modeId}
              type="button"
              disabled={sessionActive}
              onClick={() => onSelectMode(modeId)}
              aria-current={active ? 'page' : undefined}
              aria-label={`${index + 1} ${title}`}
              title={sessionActive ? t.nav.switchLockedTitle : t.nav.shortcutHint(index + 1, title)}
              className={`mode-option${active ? ' active' : ''}`}
            >
              <kbd className="keycap">{index + 1}</kbd>
              <span>{title}</span>
            </button>
          )
        })}
      </nav>

      <div className="top-status">
        <span className="local-status" data-short-label={t.nav.localEngineShort}>
          <span className="status-dot" />
          <span className="local-status-text">{t.nav.localEngineReady}</span>
        </span>
        <button
          type="button"
          onClick={toggleLang}
          className="lang-toggle"
          aria-label={t.nav.switchLangAria}
          title={t.nav.switchLangTitle}
        >
          <Languages size={13} />
          <span>{t.nav.langBadge}</span>
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          className="theme-toggle"
          aria-label={theme === 'dark' ? t.nav.switchToLight : t.nav.switchToDark}
          title={theme === 'dark' ? t.nav.switchToLight : t.nav.switchToDark}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <time className="time-display" dateTime={now.toISOString()}>{formatClock(now)}</time>
      </div>
    </header>
  )
}
