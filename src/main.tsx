import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

try {
  const storedTheme = localStorage.getItem('lockin.theme.v1')
  document.documentElement.dataset.theme = storedTheme === 'light' ? 'light' : 'dark'
  const storedLang = localStorage.getItem('lockin.lang.v1')
  document.documentElement.lang = storedLang === 'zh' ? 'zh-CN' : 'en'
} catch {
  document.documentElement.dataset.theme = 'dark'
  document.documentElement.lang = 'en'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
