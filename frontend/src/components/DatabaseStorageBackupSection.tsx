import { useEffect, useState, type FormEvent } from 'react';
import { apiClient, getApiBaseUrl } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import './desktop.css';

type Run = { id: number; created_at: string; status: string; filename: string; size_bytes: number; record_count: number; message: string };
type BackupState = { enabled: boolean; cloud_name: string; api_key: string; has_secret: boolean; next_run_at: string | null; last_success_at: string | null; history: Run[] };
const when = (value: string | null) => value ? new Date(value).toLocaleString() : 'Not yet';

export function DatabaseStorageBackupSection() {
  const { user } = useAuth();
  const [state, setState] = useState<BackupState | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [cloud, setCloud] = useState('');
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const owner = user?.role === 'OWNER';
  async function refresh(fill = false) {
    const data = await apiClient.get<BackupState>('/desktop/backups/settings/', undefined, { bypassCache: true });
    setState(data);
    if (fill) { setEnabled(data.enabled); setCloud(data.cloud_name); setKey(data.api_key); }
  }
  useEffect(() => {
    if (!owner) return;
    void refresh(true).catch(e => setError(e.message));
    const timer = setInterval(() => { void refresh().catch(e => setError(e.message)); }, 5000);
    return () => clearInterval(timer);
  }, [owner]);
  async function action(task: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await task(); } catch (err) { setError(err instanceof Error ? err.message : 'Operation failed.'); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    await action(async () => {
      await apiClient.request('/desktop/backups/settings/', { method: 'PUT', body: JSON.stringify({ enabled, cloud_name: cloud, api_key: key, api_secret: secret }) });
      setSecret(''); await refresh();
      setNotice(enabled ? 'Saved. The first backup will start within 30 seconds, then every hour.' : 'Automatic cloud backup is paused.');
    });
  }
  async function download() {
    await action(async () => {
      await refresh(); // Refresh an expired login before downloading the file.
      const response = await fetch(`${getApiBaseUrl()}/desktop/backups/export/`, { credentials: 'include', headers: { Authorization: `Bearer ${localStorage.getItem('zamzam_access_token')}` } });
      if (!response.ok) throw new Error('JSON export failed. Please sign in again and retry.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url;
      link.download = response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] || 'zamzam-backup.json';
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      setNotice('JSON export created. A local copy is also saved in your workspace backup folder.');
    });
  }
  async function restore(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    await action(async () => {
      const form = new FormData(); form.append('file', file); form.append('password', password); form.append('confirmation', confirmation);
      await apiClient.post('/desktop/backups/restore/', form);
      // Sign out this desktop; the selected backup determines valid accounts.
      localStorage.clear(); window.location.assign('/login');
    });
  }
  if (!owner) return <section className="zz-panel">Database backup and restore are available to the business owner.</section>;
  return <div>
    {error && <p className="zz-error" role="alert">{error}</p>}
    {notice && <p className="zz-success" role="status">{notice}</p>}
    <section className="zz-panel">
      <div className="zz-eyebrow">YOUR DATA, ON THIS COMPUTER</div><h2>Local database & hourly backup</h2>
      <p>Billing and daily work use local PostgreSQL. Cloudinary stores a protected JSON copy every hour while Zamzam is running and this computer is awake. Closing the window keeps backup running in the system tray.</p>
      <div className="zz-grid">
        <div className="zz-stat"><small>Automatic upload</small><strong>{state ? (state.enabled ? 'Every 60 minutes' : 'Not enabled') : 'Loading…'}</strong></div>
        <div className="zz-stat"><small>Last confirmed cloud backup</small><strong>{when(state?.last_success_at || null)}</strong></div>
        <div className="zz-stat"><small>Next attempt</small><strong>{state?.enabled ? when(state.next_run_at) : 'Paused'}</strong></div>
      </div>
      <div className="zz-actions"><button disabled={busy} onClick={download}>Download JSON now</button><button className="zz-secondary" disabled={busy || !state?.enabled} onClick={() => action(async () => {
        await apiClient.post('/desktop/backups/upload/'); setNotice('Upload requested. The history below will show the result.'); await refresh();
      })}>Back up to Cloudinary now</button></div>
      <p><small>Offline uploads retry every 5 minutes. Missed backups are attempted when the app resumes. JSON includes database records and document references; copy the workspace media folder separately to preserve uploaded images and documents.</small></p>
    </section>
    <section className="zz-panel"><h2>Cloudinary connection</h2><p>Enter the credentials from your Cloudinary account. Your API secret is encrypted locally and never returned to this screen.</p>
      <form className="zz-form" onSubmit={save}>
        <div className="zz-grid"><label>Cloud name<input required value={cloud} onChange={e => setCloud(e.target.value)} autoComplete="off" /></label><label>API key<input required value={key} onChange={e => setKey(e.target.value)} autoComplete="off" /></label><label>API secret<input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="new-password" placeholder={state?.has_secret ? 'Saved — leave blank to keep' : 'Enter API secret'} /></label></div>
        <label className="zz-toggle"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />Enable hourly JSON uploads</label>
        <div><button disabled={busy || !state}>Save backup settings</button></div>
      </form>
      <p><small>Cloud files are retained in your account. Local copies of the latest 168 successful uploads are retained; failed uploads and manual exports are kept. Review storage usage periodically.</small></p>
    </section>
    <section className="zz-panel"><h2>Backup history</h2><div className="zz-history"><table><thead><tr><th>TIME</th><th>RESULT</th><th>RECORDS</th><th>DETAIL</th></tr></thead><tbody>
      {state?.history.map(run => <tr key={run.id}><td>{when(run.created_at)}</td><td>{run.status}</td><td>{run.record_count.toLocaleString()}</td><td>{run.message || 'Creating and uploading JSON…'}<br /><small>{run.filename}</small></td></tr>)}
      {!state?.history.length && <tr><td colSpan={4}>No cloud backups recorded yet.</td></tr>}
    </tbody></table></div></section>
    <section className="zz-panel"><h2>Restore a JSON backup</h2><p>Restore replaces the current business records. A safety copy is saved first. Use a backup from this desktop version; after restore, sign in with an owner account from that backup.</p>
      <form onSubmit={restore} className="zz-form">
        <label>Backup JSON<input type="file" accept=".json,application/json" required onChange={e => setFile(e.target.files?.[0] || null)} /></label>
        <div className="zz-grid"><label>Current owner password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label><label>Type RESTORE to replace current data<input required pattern="RESTORE" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label></div>
        <div><button className="zz-danger" disabled={busy || !file || confirmation !== 'RESTORE'}>Verify & restore backup</button></div>
      </form>
    </section>
  </div>;
}
