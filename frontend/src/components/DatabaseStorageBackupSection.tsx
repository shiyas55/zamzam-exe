import { useEffect, useState, type FormEvent } from 'react';
import { apiClient, getApiBaseUrl } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import './desktop.css';

type Run = { id: number; created_at: string; status: string; filename: string; size_bytes: number; record_count: number; message: string };
type LocalFile = { filename: string; size_bytes: number; created_at: string };
type BackupState = {
  enabled: boolean;
  cloud_name: string;
  api_key: string;
  has_secret: boolean;
  next_run_at: string | null;
  last_success_at: string | null;
  local_auto_enabled?: boolean;
  local_backup_dir?: string;
  local_backup_count?: number;
  last_local_backup_at?: string | null;
  local_files?: LocalFile[];
  history: Run[];
};
const when = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : 'Not yet';
const fmtSize = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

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
      setNotice(enabled ? 'Optional Cloudinary sync saved.' : 'Optional Cloudinary sync paused. Local automatic backups remain active.');
    });
  }
  async function triggerAuthDownload(urlPath: string, fallbackName: string) {
    const response = await fetch(`${getApiBaseUrl()}${urlPath}`, { credentials: 'include', headers: { Authorization: `Bearer ${localStorage.getItem('zamzam_access_token')}` } });
    if (!response.ok) throw new Error('JSON download failed. Please sign in again and retry.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url;
    link.download = response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] || fallbackName;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function backupLocalNow() {
    await action(async () => {
      const res = await apiClient.post<{ detail: string }>('/desktop/backups/local/');
      await refresh();
      setNotice(res.detail || 'Local JSON backup saved to your workspace backups folder.');
    });
  }
  async function download() {
    await action(async () => {
      await refresh();
      await triggerAuthDownload('/desktop/backups/export/', 'zamzam-backup.json');
      setNotice('JSON exported and saved inside your local backups folder.');
    });
  }
  async function restore(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    await action(async () => {
      const form = new FormData(); form.append('file', file); form.append('password', password); form.append('confirmation', confirmation);
      await apiClient.post('/desktop/backups/restore/', form);
      localStorage.clear(); window.location.assign('/login');
    });
  }
  if (!owner) return <section className="zz-panel">Database backup and restore are available to the business owner.</section>;
  return <div>
    {error && <p className="zz-error" role="alert">{error}</p>}
    {notice && <p className="zz-success" role="status">{notice}</p>}
    <section className="zz-panel">
      <div className="zz-eyebrow">LOCAL STORAGE & AUTO BACKUP</div><h2>Local PostgreSQL &amp; Automatic File Backup</h2>
      <p>All billing, customers, routes, and payments are stored locally on this PC. The backend automatically saves a verified JSON backup into your local workspace folder every 60 minutes while Zamzam is running.</p>
      <div className="zz-grid">
        <div className="zz-stat"><small>Local Auto Backup</small><strong>{state ? 'Active · Every 60 minutes' : 'Loading…'}</strong></div>
        <div className="zz-stat"><small>Last Local Backup</small><strong>{when(state?.last_local_backup_at)}</strong></div>
        <div className="zz-stat"><small>Saved Local Files</small><strong>{state ? `${state.local_backup_count ?? state.local_files?.length ?? 0} JSON files` : 'Loading…'}</strong></div>
      </div>
      {state?.local_backup_dir && <div className="zz-path">Folder: {state.local_backup_dir}</div>}
      <div className="zz-actions" style={{ marginTop: '14px' }}>
        <button disabled={busy} onClick={backupLocalNow}>Back up locally now</button>
        <button className="zz-secondary" disabled={busy} onClick={download}>Export &amp; Download JSON</button>
      </div>
      <p style={{ marginTop: '10px' }}><small>Up to 168 automatic hourly JSON snapshots are kept locally in your backups folder with zero internet required.</small></p>
    </section>

    <section className="zz-panel"><h2>Saved Local Backup Files</h2><div className="zz-history"><table><thead><tr><th>SAVED AT</th><th>FILENAME</th><th>SIZE</th><th>ACTION</th></tr></thead><tbody>
      {state?.local_files?.map(item => <tr key={item.filename}><td>{when(item.created_at)}</td><td>{item.filename}</td><td>{fmtSize(item.size_bytes)}</td><td><button type="button" className="zz-secondary" style={{ padding: '5px 10px', fontSize: '12px' }} disabled={busy} onClick={() => action(() => triggerAuthDownload(`/desktop/backups/files/${encodeURIComponent(item.filename)}/`, item.filename))}>Download</button></td></tr>)}
      {!state?.local_files?.length && <tr><td colSpan={4}>No local backup files yet. Click &ldquo;Back up locally now&rdquo; or wait for the hourly scheduler.</td></tr>}
    </tbody></table></div></section>

    <section className="zz-panel"><h2>Backup Run History</h2><div className="zz-history"><table><thead><tr><th>TIME</th><th>RESULT</th><th>RECORDS</th><th>DETAIL</th></tr></thead><tbody>
      {state?.history.map(run => <tr key={run.id}><td>{when(run.created_at)}</td><td>{run.status}</td><td>{run.record_count.toLocaleString()}</td><td>{run.message || 'Saving JSON snapshot…'}<br /><small>{run.filename}</small></td></tr>)}
      {!state?.history.length && <tr><td colSpan={4}>No backup runs recorded yet.</td></tr>}
    </tbody></table></div></section>

    <section className="zz-panel"><h2>Restore a JSON Backup</h2><p>Restore replaces current records safely with an automatic pre-restore local backup. Sign in with an owner account from the restored backup afterward.</p>
      <form onSubmit={restore} className="zz-form">
        <label>Backup JSON<input type="file" accept=".json,application/json" required onChange={e => setFile(e.target.files?.[0] || null)} /></label>
        <div className="zz-grid"><label>Current owner password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label><label>Type RESTORE to confirm<input required pattern="RESTORE" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label></div>
        <div><button className="zz-danger" disabled={busy || !file || confirmation !== 'RESTORE'}>Verify &amp; Restore Backup</button></div>
      </form>
    </section>

    <section className="zz-panel">
      <details className="zz-details">
        <summary>Optional Cloud Sync (Cloudinary)</summary>
        <p style={{ marginTop: '10px' }}><small>Leave blank if you only want local backups. If configured, hourly local JSON snapshots are also uploaded to Cloudinary.</small></p>
        <form className="zz-form" onSubmit={save}>
          <div className="zz-grid"><label>Cloud name<input required value={cloud} onChange={e => setCloud(e.target.value)} autoComplete="off" /></label><label>API key<input required value={key} onChange={e => setKey(e.target.value)} autoComplete="off" /></label><label>API secret<input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="new-password" placeholder={state?.has_secret ? 'Saved — leave blank to keep' : 'Enter API secret'} /></label></div>
          <label className="zz-toggle"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />Also upload hourly snapshots to Cloudinary</label>
          <div className="zz-actions">
            <button disabled={busy || !state}>Save Cloud Settings</button>
            {state?.enabled && <button type="button" className="zz-secondary" disabled={busy} onClick={() => action(async () => {
              await apiClient.post('/desktop/backups/upload/'); setNotice('Cloud upload requested. Check history above.'); await refresh();
            })}>Upload to Cloud now</button>}
          </div>
        </form>
      </details>
    </section>
  </div>;
}
