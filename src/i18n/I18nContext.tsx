import { createContext, useContext } from 'react'
import { getTranslations, type AppLang } from './translations'

interface I18nContextValue {
  lang: AppLang
  t: ReturnType<typeof getTranslations>
  toggleLang: () => void
}

export const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  t: getTranslations('en'),
  toggleLang: () => undefined,
})

export function useI18n() {
  return useContext(I18nContext)
}
