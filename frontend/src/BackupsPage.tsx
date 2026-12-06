// The Backups page (ADR 0007): the backup key for the emergency kit, Google accounts,
// Back up now, restore (from Drive or a file), export and the backup history.

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  backUpNow,
  connectGoogleAccount,
  createBackupKey,
  disconnectGoogleAccount,
  getBackupStatus,
  importBackupKey,
  listBackupFiles,
  restoreFromDrive,
  restoreFromFile,
  showBackupKey,
  type BackupAccount,
  type BackupFile,
  type BackupStatus,
  type RestoreResult,
} from "./api";
import { Loading, PageHeader } from "./controls";
import { formatDateTime } from "./dates";
import { Icon, type IconName } from "./icons";
import { useApp } from "./store";

type Act = (action: () => Promise<string | void>) => Promise<void>;

function describeRestore(result: RestoreResult): string {
  const { context = 0, project = 0, task = 0 } = result.counts;
  const held = `${context} contexts, ${project} projects and ${task} tasks`;
  return result.tested
    ? `Test restore passed: the backup holds ${held}. Nothing was changed.`
    : `Restored ${held}. The data from before the restore is saved in ${result.safety_copy}.`;
}

/** A section heading with its icon. */
const PanelTitle = ({ icon, title }: { icon: IconName; title: string }) => (
  <h2 className="panel-title">
    <span className="panel-icon">
      <Icon name={icon} size={18} />
    </span>
    {title}
  </h2>
);

const RESTORE_WARNING =
  "Replace all your data (contexts, projects, tasks, subjects and study sessions) with this backup? The current data is saved to backend/backups first.";

export function BackupsPage() {
  const { dataVersion, changed, report } = useApp();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    getBackupStatus().then(setStatus, report);
  }, [dataVersion, report]);

  const act: Act = useCallback(
    async (action) => {
      setWorking(true);
      setNotice(null);
      try {
        const message = await action();
        if (message) setNotice(message);
      } catch (error) {
        report(error);
      } finally {
        setWorking(false);
        changed(); // reloads this page's status, and every view after a restore
      }
    },
    [changed, report],
  );

  const header = (
    <PageHeader icon="cloud" title="Backups">
      <span className="no-print">
        Encrypted snapshots of your contexts, projects, tasks, subjects and study sessions, uploaded once a day to every
        connected Google Drive account while the server runs.
      </span>
    </PageHeader>
  );
  if (!status) {
    return (
      <>
        {header}
        <Loading rows={4} />
      </>
    );
  }

  const warnings = [
    !status.key_exists && "There is no backup key yet. Create one below.",
    !status.google_configured &&
      "Google isn't set up yet. Follow “Backups to Google Drive” in README.md, then restart the server.",
    status.accounts.length < 2 && "Connect at least two Google accounts, so losing one doesn't lose your backups.",
  ].filter(Boolean);

  return (
    <>
      {header}
      {warnings.length > 0 && (
        <div className="warnings no-print">
          <Icon name="alert" size={18} />
          <ul>
            {warnings.map((warning) => (
              <li key={String(warning)}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      {notice && (
        <p className="notice no-print" role="status">
          <Icon name="checkCircle" size={18} />
          <span>{notice}</span>
        </p>
      )}

      <KeySection keyExists={status.key_exists} act={act} />

      <section className="panel no-print">
        <PanelTitle icon="upload" title="Back up now" />
        <button
          type="button"
          className="primary"
          disabled={working || status.running || !status.key_exists || status.accounts.length === 0}
          onClick={() =>
            void act(async () => {
              const runs = await backUpNow();
              const failed = runs.filter((run) => run.status === "failed");
              return failed.length === 0
                ? `Backed up to ${runs.length} account${runs.length === 1 ? "" : "s"}.`
                : `Backup failed for ${failed.map((run) => run.account_email).join(", ")}. See the history below.`;
            })
          }
        >
          {working || status.running ? <span className="spinner" aria-hidden="true" /> : <Icon name="upload" size={16} />}
          {working || status.running ? "Working…" : "Back up now"}
        </button>
      </section>

      <section className="panel no-print">
        <PanelTitle icon="user" title="Google accounts" />
        {status.accounts.length === 0 && <p className="empty">No accounts connected.</p>}
        <ul className="account-list">
          {status.accounts.map((account) => (
            <AccountItem key={account.id} account={account} act={act} working={working} />
          ))}
        </ul>
        <button
          type="button"
          disabled={working || !status.google_configured}
          onClick={() =>
            void act(async () => {
              const { auth_url } = await connectGoogleAccount();
              window.location.assign(auth_url);
            })
          }
        >
          <Icon name="plus" size={16} />
          Connect a Google account
        </button>
      </section>

      <RestoreFileSection act={act} working={working} />

      <section className="panel no-print">
        <PanelTitle icon="download" title="Export" />
        <p className="hint">Everything as readable, unencrypted JSON, deleted tasks included.</p>
        <a className="button-link" href="/api/export" download>
          <Icon name="download" size={16} />
          Download export (JSON)
        </a>
      </section>

      <section className="panel no-print">
        <PanelTitle icon="clock" title="History" />
        {status.runs.length === 0 ? (
          <p className="empty">No backups yet.</p>
        ) : (
          <div className="table-card">
            <table className="report runs">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Account</th>
                  <th>How</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {status.runs.map((run) => (
                  <tr key={run.id}>
                    <td>{formatDateTime(run.finished_at)}</td>
                    <td>{run.account_email}</td>
                    <td>{run.trigger === "manual" ? "Back up now" : "Daily"}</td>
                    <td className={run.status === "failed" ? "failed" : ""}>
                      <span className={`chip ${run.status === "ok" ? "done" : "overdue"}`}>
                        <Icon name={run.status === "ok" ? "check" : "x"} size={12} />
                        {run.status === "ok" ? "OK" : "Failed"}
                      </span>
                      {run.error && ` ${run.error}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function KeySection({ keyExists, act }: { keyExists: boolean; act: Act }) {
  const [shown, setShown] = useState<string | null>(null);
  const [typed, setTyped] = useState("");

  function enterKey(event: FormEvent) {
    event.preventDefault();
    void act(async () => {
      await importBackupKey(typed);
      setTyped("");
      return "Backup key saved. You can now restore backups made with it.";
    });
  }

  return (
    <section className="panel key-section">
      <PanelTitle icon="key" title="Backup key" />
      <p className="hint">
        Every backup is encrypted with this key. Keep a printed or written copy in your emergency kit: without it, no
        backup can be read, on this laptop or any other.
      </p>
      {!keyExists && (
        <div className="key-actions no-print">
          <button
            type="button"
            className="primary"
            onClick={() =>
              void act(async () => {
                setShown((await createBackupKey()).key);
                return "Backup key created. Copy it into your emergency kit now.";
              })
            }
          >
            <Icon name="key" size={16} />
            Create backup key
          </button>
          <form className="add-form key-form" onSubmit={enterKey}>
            <input
              aria-label="Backup key from your emergency kit"
              placeholder="Or, on a new laptop, enter the key from your emergency kit"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
            <button type="submit">Save key</button>
          </form>
        </div>
      )}
      {keyExists && shown === null && (
        <button
          type="button"
          className="no-print"
          onClick={() =>
            void act(async () => {
              setShown((await showBackupKey()).key);
            })
          }
        >
          <Icon name="eye" size={16} />
          Show backup key
        </button>
      )}
      {shown !== null && (
        <>
          <p className="backup-key">{shown}</p>
          <div className="actions no-print">
            <button type="button" onClick={() => window.print()}>
              <Icon name="printer" size={16} />
              Print
            </button>
            <button type="button" onClick={() => setShown(null)}>
              Hide
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function AccountItem({ account, act, working }: { account: BackupAccount; act: Act; working: boolean }) {
  const [files, setFiles] = useState<BackupFile[] | null>(null);
  const [open, setOpen] = useState(false);

  function toggleFiles() {
    if (open) return setOpen(false);
    setOpen(true);
    void act(async () => {
      setFiles(await listBackupFiles(account));
    });
  }

  function restore(file: BackupFile, test: boolean) {
    if (!test && !window.confirm(RESTORE_WARNING)) return;
    void act(async () => describeRestore(await restoreFromDrive(account, file, test)));
  }

  return (
    <li>
      <div className="account">
        <span className="avatar" aria-hidden="true">
          {account.email.slice(0, 1).toUpperCase()}
        </span>
        <strong>{account.email}</strong>
        <span className="hint">
          {account.last_ok_at ? `Last backup ${formatDateTime(account.last_ok_at)}` : "No backup yet"}
        </span>
        <span className="account-actions">
          <button type="button" className="ghost" onClick={toggleFiles}>
            <Icon name={open ? "chevronDown" : "chevronRight"} size={15} />
            {open ? "Hide backups" : "Backups in Drive"}
          </button>
          <button
            type="button"
            className="ghost danger"
            onClick={() => {
              if (window.confirm(`Stop backing up to ${account.email}? Its backups stay in its Drive.`)) {
                void act(() => disconnectGoogleAccount(account));
              }
            }}
          >
            Disconnect
          </button>
        </span>
      </div>
      {account.last_error && <p className="failed">{account.last_error}</p>}
      {open && files !== null && (
        <ul className="file-list">
          {files.length === 0 && <li className="empty">No backups in this account yet.</li>}
          {files.map((file) => (
            <li key={file.id}>
              <span>{formatDateTime(file.created_at)}</span>
              <span className="hint">{file.size === null ? "" : `${(file.size / 1024).toFixed(1)} KB`}</span>
              <button type="button" disabled={working} onClick={() => restore(file, true)}>
                Test restore
              </button>
              <button type="button" disabled={working} className="danger" onClick={() => restore(file, false)}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function RestoreFileSection({ act, working }: { act: Act; working: boolean }) {
  const [file, setFile] = useState<File | null>(null);

  function restore(test: boolean) {
    if (!file || (!test && !window.confirm(RESTORE_WARNING))) return;
    void act(async () => describeRestore(await restoreFromFile(file, test)));
  }

  return (
    <section className="panel no-print">
      <PanelTitle icon="file" title="Restore from a file" />
      <p className="hint">
        A backup downloaded from Drive by hand, or a copy saved in backend/backups before a restore.
      </p>
      <div className="actions">
        <input
          type="file"
          accept=".enc"
          aria-label="Backup file"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <button type="button" disabled={!file || working} onClick={() => restore(true)}>
          Test restore
        </button>
        <button type="button" disabled={!file || working} className="danger" onClick={() => restore(false)}>
          Restore
        </button>
      </div>
    </section>
  );
}
