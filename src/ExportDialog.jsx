import {useEffect, useRef, useState} from 'react';
import {LockKey} from '@phosphor-icons/react';
import {setExportPrompt, validExportCode} from './exportGate.mjs';
import {useLanguage} from './i18n.jsx';

export default function ExportDialog() {
  const dialog = useRef(null), field = useRef(null), pending = useRef(null);
  const [error, setError] = useState('');
  const {t} = useLanguage();
  function finish(unlocked) {
    const done = pending.current;
    pending.current = null;
    dialog.current?.close();
    if (field.current) field.current.value = '';
    done?.(unlocked);
  }
  useEffect(() => {
    setExportPrompt(() => new Promise(resolve => {
      if (pending.current) {resolve(false); return;}
      pending.current = resolve;
      setError('');
      dialog.current.showModal();
      field.current.focus();
    }));
    const cancel = () => finish(false);
    window.addEventListener('hashchange', cancel);
    return () => {
      setExportPrompt(null);
      window.removeEventListener('hashchange', cancel);
      cancel();
    };
  }, []);
  async function submit(event) {
    event.preventDefault();
    const ticket = pending.current;
    try {
      const valid = await validExportCode(field.current.value);
      if (ticket !== pending.current) return;
      if (valid) return finish(true);
      setError('密码不正确，请重试。');
      field.current.select();
    } catch { setError('请使用本机网页或 HTTPS 验证密码。'); }
  }
  return <dialog ref={dialog} className="export-dialog" aria-labelledby="gate-title"
    onCancel={e=>{e.preventDefault();finish(false);}}>
    <form onSubmit={submit}>
      <h2 id="gate-title"><LockKey size={22}/>{t('验证导出密码')}</h2>
      <label>{t('导出密码')}<input type="password" ref={field} autoComplete="off" maxLength={128}
        onChange={()=>setError('')} required/></label>
      {error && <p className="error" role="alert">{t(error)}</p>}
      <div className="button-row">
        <button className="button" type="button" onClick={()=>finish(false)}>{t('取消')}</button>
        <button className="primary" type="submit">{t('解锁')}</button>
      </div>
    </form>
  </dialog>;
}
