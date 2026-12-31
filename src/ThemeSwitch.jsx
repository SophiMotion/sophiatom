import {useState, useLayoutEffect} from 'react';
import {Moon, Sun} from '@phosphor-icons/react';
import {useLanguage} from './i18n.jsx';

const key='sophiatom-theme';
export default function ThemeSwitch() {
  const {t}=useLanguage();
  const [dark,setDark]=useState(()=>{
    try {return localStorage.getItem(key)==='dark';} catch {return false;}
  });
  useLayoutEffect(()=>{
    const theme=dark?'dark':'light';
    document.documentElement.dataset.theme=theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark?'#101824':'#f5f7fa');
    try {localStorage.setItem(key,theme);} catch { /* Private window */ }
  },[dark]);
  const label=t(dark?'切换浅色模式':'切换深色模式');
  const Icon=dark?Sun:Moon;
  return <button className="button top-save theme-switch" type="button" title={label}
    aria-label={label} onClick={()=>setDark(value=>!value)}>
    <Icon size={18} weight="duotone"/><span>{t(dark?'浅色':'深色')}</span>
  </button>;
}
