import { useEffect, useRef, useState } from 'react';
import { Mail, UserRound, X } from 'lucide-react';
import { emailAccount } from '../lib/api';
import { useLocale } from '../lib/i18n';
import './emailAccount.css';

export function EmailAccount({ email, preview }: { email: string | null; preview?: boolean }) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt, seconds > 0]);

  async function submit(action: 'verify' | 'code' | 'logout') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await emailAccount(action, address.trim(), code);
      if (action === 'code') {
        setCode('');
        setSent(true);
        setNow(Date.now());
        setRetryAt(Date.now() + 60000);
        requestAnimationFrame(() => input.current?.focus());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Please try again.', 'Coba lagi.', '請再試一次。'));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="mj-email-entry" onClick={() => dialog.current?.showModal()}>
      {email ? <UserRound size={16} /> : <Mail size={16} />}
      {email ? t('Account', 'Akun', '帳戶') : t('Sign in / Register', 'Masuk / Daftar', '登入 / 註冊')}
    </button>
    <dialog className="mj-email" ref={dialog} aria-labelledby="email-heading"
      onCancel={e => { if (busy) e.preventDefault(); }}>
      <button type="button" className="mj-email-close" disabled={busy}
        aria-label={t('Close', 'Tutup', '關閉')} onClick={() => dialog.current?.close()}><X size={19} /></button>
      <div className="mj-email-mark" aria-hidden="true">中</div>
      <h2 id="email-heading">{email ? t('Your account', 'Akun Anda', '你的帳戶') :
        sent ? t('Check your inbox', 'Periksa email', '查看信箱') :
        t('Sign in or register', 'Masuk atau daftar', '登入或註冊')}</h2>
      {preview && <p><strong>Private preview</strong>
        <br />Use the email address that received the first MahjongNOW test code.
        Accounts may reset when the server restarts.</p>}
      {email ? <p>{email}</p> : sent ?
        <p role="status">{t('We sent a 6-digit code to', 'Kode 6 digit dikirim ke', '六位數驗證碼已寄至')} <b>{address}</b>.
          {' '}{t('It expires in 10 minutes.', 'Berlaku 10 menit.', '有效期限為 10 分鐘。')}</p> :
        <p>{t('New here? Verify your email to save this guest profile. An existing email opens its saved profile instead.',
          'Verifikasi email baru untuk menyimpan profil tamu ini. Email terdaftar membuka profil sebelumnya.',
          '首次驗證將儲存目前的訪客資料。已註冊的信箱會開啟原有帳戶。')}</p>}
      <form onSubmit={e => { e.preventDefault(); void submit(email ? 'logout' : sent ? 'verify' : 'code'); }}>
        {!email && (sent ?
          <label>{t('Email code', 'Kode email', '驗證碼')}
            <input key="code" ref={input} autoComplete="one-time-code" inputMode="numeric"
              pattern="[0-9]{6}" required value={code} placeholder="000000"
              onChange={e => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))} />
          </label> :
          <label>{t('Email address', 'Alamat email', '電子信箱')}
            <input key="address" type="email" required autoComplete="email" maxLength={254}
              placeholder="you@example.com" value={address} readOnly={busy}
              onChange={e => { setAddress(e.target.value); setError(''); }} />
          </label>)}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="mj-email-primary" disabled={busy || (!email && sent && code.length !== 6)}>
          {busy ? t('Please wait…', 'Tunggu…', '請稍候…') : email ? t('Sign out', 'Keluar', '登出') :
            sent ? t('Verify and play', 'Verifikasi dan main', '驗證並開始') : t('Send code', 'Kirim kode', '傳送驗證碼')}
        </button>
      </form>
      {!email && sent && <div className="mj-email-links">
        <button type="button" disabled={busy} onClick={() => { setSent(false); setError(''); setCode(''); }}>
          {t('Change email', 'Ganti email', '變更信箱')}
        </button>
        <button type="button" disabled={busy || seconds > 0} onClick={() => void submit('code')}>
          {t('Resend', 'Kirim ulang', '重新傳送')}{seconds ? ' (' + seconds + 's)' : ''}
        </button>
      </div>}
    </dialog>
  </>;
}
