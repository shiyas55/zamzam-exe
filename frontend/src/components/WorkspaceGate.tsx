import { useEffect, useState, type ReactNode, type FormEvent } from 'react';
import { apiClient } from '../services/apiClient';
import './desktop.css';

export function WorkspaceGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [company, setCompany] = useState('Zamzam Foods');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pin, setPin] = useState('');
  const check = async () => {
    setError('');
    try {
      const data = await apiClient.get<{ needs_setup: boolean }>('/desktop/workspace/', undefined, { bypassCache: true });
      setNeedsSetup(data.needs_setup);
      setReady(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Cannot open the local database.'); }
  };
  useEffect(() => { void check(); }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirmation) { setError('The passwords do not match.'); return; }
    setBusy(true); setError('');
    try {
      await apiClient.post('/desktop/workspace/', { business_name: company, username, password, settings_pin: pin });
      setNeedsSetup(false);
    } catch (err) { setError(err instanceof Error ? err.message : 'Workspace creation failed.'); }
    finally { setBusy(false); }
  }
  if (ready && !needsSetup) return children;
  return <main className="zz-welcome"><section className="zz-panel zz-setup">
    <div className="zz-eyebrow">ZAMZAM FOODS · DESKTOP</div>
    <h1>{needsSetup ? 'Create your workspace' : 'Opening your workspace'}</h1>
    <p>Your bills, shops, payments and staff stay in the local database on this computer.</p>
    {error && <p role="alert" className="zz-error">{error}</p>}
    {!ready && (error ? <button onClick={check}>Try again</button> : <p>Connecting to local PostgreSQL…</p>)}
    {needsSetup && <form onSubmit={submit} className="zz-form">
      <label>Business name<input required maxLength={200} value={company} onChange={e => setCompany(e.target.value)} /></label>
      <label>Owner username<input required maxLength={150} autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></label>
      <label>Owner password<input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label>Confirm password<input required type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
      <label>Settings PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} value={pin} onChange={e => setPin(e.target.value)} /><small>Choose 4 digits to protect business settings.</small></label>
      <button disabled={busy} type="submit">{busy ? 'Creating…' : 'Create & open workspace'}</button>
      <small>Automatic hourly local backups run in the background; see Settings → Database & backup.</small>
    </form>}
  </section></main>;
}
