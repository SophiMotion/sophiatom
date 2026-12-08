import {createContext, useContext, useEffect, useMemo, useState} from 'react';
import {languageOptions, normalizeLanguage, translate} from './translations.mjs';

const storageKey = 'servo-car-studio-language';
const LanguageContext = createContext(null);

function readLanguage() {
  try { return normalizeLanguage(localStorage.getItem(storageKey)); }
  catch { return 'zh-CN'; }
}

export function LanguageProvider({children}) {
  const [language, setLanguage] = useState(readLanguage);
  const value = useMemo(() => ({
    language,
    setLanguage,
    t: (text, ...values) => translate(language, text, ...values),
  }), [language]);

  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem(storageKey, language); } catch { /* Browsing without storage is supported. */ }
  }, [language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageSelect() {
  const {language, setLanguage, t} = useLanguage();
  return <select className="language-select" aria-label={t('语言')} value={language}
    onChange={event => setLanguage(event.target.value)}>
    {languageOptions.map(([code, label]) => <option key={code} lang={code} value={code}>{label}</option>)}
  </select>;
}

