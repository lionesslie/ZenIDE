import { useEffect, useState } from "react";
import * as api from "../api";
import { useStore } from "../store";
import { getModel } from "../editor/models";
import { joinPath, pathKey } from "../utils/path";
import type { GitEntry } from "../types";
import {
  GitBranchIcon,
  PlusIcon,
  RefreshIcon,
  ErrorIcon,
} from "./Icons";

function statusClass(status: string): string {
  switch (status) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "U":
    case "?":
      return "untracked";
    case "M":
    default:
      return "modified";
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case "M":
      return "Modified";
    case "A":
      return "Added";
    case "D":
      return "Deleted";
    case "R":
      return "Renamed";
    case "U":
    case "?":
      return "Untracked";
    default:
      return status;
  }
}

export function GitPanel() {
  const workspace = useStore((state) => state.workspace);
  const git = useStore((state) => state.git);
  const branches = useStore((state) => state.gitBranches);
  const log = useStore((state) => state.gitLog);
  const loading = useStore((state) => state.gitLoading);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [githubUser, setGithubUser] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");

  useEffect(() => { void api.githubStatus().then(setGithubUser).catch(() => undefined); }, []);
  useEffect(() => {
    if (workspace && git?.is_repo) {
      void api.gitRemoteUrl(workspace).then((url) => setRemoteUrl(url ?? "")).catch(() => undefined);
    }
  }, [workspace, git?.is_repo]);

  const connectGithub = async () => {
    if (!token.trim()) return;
    setBusy(true);
    try {
      const username = await api.githubConnect(token.trim());
      setGithubUser(username);
      setToken("");
      useStore.getState().toast(`Connected to GitHub as ${username}.`, "success");
    } catch (error) { useStore.getState().toast(String(error), "error"); }
    finally { setBusy(false); }
  };

  const saveRemote = async () => {
    if (!workspace || !remoteUrl.trim()) return;
    setBusy(true);
    try {
      const saved = await api.gitSetRemote(workspace, remoteUrl.trim());
      setRemoteUrl(saved);
      useStore.getState().toast("GitHub origin saved.", "success");
    } catch (error) { useStore.getState().toast(String(error), "error"); }
    finally { setBusy(false); }
  };

  const accountControls = <div className="git-account-box">
    <div className="section-title">GITHUB ACCOUNT</div>
    {githubUser ? <div className="git-account-row">
      <span>Connected: {githubUser}</span>
      <button className="small-button" onClick={() => { void api.githubDisconnect().then(() => setGithubUser(null)); }}>Disconnect</button>
    </div> : <>
      <input className="form-input" type="password" autoComplete="off" value={token}
        placeholder="GitHub fine-grained access token" onChange={(event) => setToken(event.target.value)} />
      <button className="small-button" disabled={busy || !token.trim()} onClick={() => void connectGithub()}>Connect GitHub</button>
      <p className="settings-hint">Use a token with repository Contents read/write access. Kept in memory for this session only.</p>
      <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Create a GitHub token</a>
    </>}
  </div>;

  if (!workspace) {
    return (
      <div className="empty-panel">
        <p>Open a folder for source control.</p>
      </div>
    );
  }

  const refreshAll = async () => {
    const state = useStore.getState();
    await Promise.all([
      state.refreshGit(),
      state.refreshBranches(),
      state.refreshGitLog(),
    ]);
  };

  const openDiff = async (entry: GitEntry) => {
    const fullPath = joinPath(workspace, entry.path);
    setBusy(true);
    try {
      const original = await api
        .gitFileHead(workspace, fullPath)
        .catch(() => "");
      let modified = "";
      if (entry.status !== "D") {
        const openFile = useStore
          .getState()
          .openFiles.find((file) => pathKey(file.path) === pathKey(fullPath));
        const model = openFile ? getModel(fullPath) : null;
        modified = model
          ? model.getValue()
          : await api.readFile(fullPath).catch(() => "");
      }
      useStore.getState().setDiff({
        path: fullPath,
        original,
        modified,
        staged: entry.staged,
      });
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!message.trim()) {
      useStore.getState().toast("Commit message cannot be empty.", "error");
      return;
    }
    setBusy(true);
    try {
      await api.gitCommit(workspace, message.trim());
      setMessage("");
      useStore.getState().toast("Changes committed.", "success");
      await refreshAll();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const pull = async () => {
    setBusy(true);
    try {
      await api.gitPull(workspace);
      useStore.getState().toast("Pull completed.", "success");
      await refreshAll();
      useStore.getState().refreshTree();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const push = async () => {
    setBusy(true);
    try {
      await api.gitPush(workspace);
      useStore.getState().toast("Push completed.", "success");
      await refreshAll();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const checkout = async (branch: string) => {
    if (!branch || branch === git?.branch) return;
    setBusy(true);
    try {
      await api.gitCheckout(workspace, branch);
      useStore.getState().toast(`Branch switched: ${branch}`, "success");
      await refreshAll();
      useStore.getState().refreshTree();
      await useStore.getState().refreshProject();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const createBranch = async () => {
    const name = window.prompt("New branch name:");
    if (!name?.trim()) return;
    setBusy(true);
    try {
      await api.gitCreateBranch(workspace, name.trim());
      useStore.getState().toast(`Branch created: ${name.trim()}`, "success");
      await refreshAll();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  const initRepo = async () => {
    setBusy(true);
    try {
      await api.gitInit(workspace);
      useStore.getState().toast("Git repository initialized.", "success");
      await refreshAll();
    } catch (error) {
      useStore.getState().toast(String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!git || !git.is_repo) {
    return (
      <div className="git-panel">
        {accountControls}
        <div className="empty-panel">
        <ErrorIcon size={26} />
        <p>{git?.error ?? "This folder is not a git repository."}</p>
        <button className="primary-button" disabled={busy} onClick={() => void initRepo()}>
          Initialize Repository
        </button>
        <button className="small-button" disabled={loading} onClick={() => void refreshAll()}>
          Refresh
        </button>
        </div>
      </div>
    );
  }

  return (
    <div className="git-panel">
      {accountControls}
      <div className="git-remote-box">
        <div className="section-title">GITHUB REPOSITORY</div>
        <input className="form-input" value={remoteUrl} placeholder="https://github.com/owner/repo.git"
          onChange={(event) => setRemoteUrl(event.target.value)} />
        <button className="small-button" disabled={busy || !remoteUrl.trim()} onClick={() => void saveRemote()}>Save origin</button>
      </div>
      <div className="git-branch-row">
        <GitBranchIcon size={14} />
        <select
          className="branch-select"
          value={git.branch}
          disabled={busy}
          onChange={(event) => void checkout(event.target.value)}
          title="Switch branch"
        >
          {(branches.includes(git.branch) || !git.branch
            ? branches
            : [git.branch, ...branches]
          ).map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </select>
        <button className="icon-button small" title="New branch" onClick={() => void createBranch()}>
          <PlusIcon size={13} />
        </button>
        <button
          className="icon-button small"
          title="Refresh"
          onClick={() => void refreshAll()}
        >
          <RefreshIcon size={13} />
        </button>
      </div>
      <div className="git-sync-row">
        <button className="small-button" disabled={busy || !githubUser || !remoteUrl.startsWith("https://github.com/")} onClick={() => void pull()}>
          Pull
        </button>
        <button className="small-button" disabled={busy || !githubUser || !remoteUrl.startsWith("https://github.com/")} onClick={() => void push()}>
          Push
        </button>
        <span className="git-sync-info">
          {git.entries.length} changes
        </span>
      </div>
      <div className="git-changes">
        {git.entries.length === 0 && (
          <div className="empty-panel small">No changes.</div>
        )}
        {git.entries.map((entry) => (
          <div
            className="git-entry"
            key={`${entry.path}-${entry.index}-${entry.worktree}`}
            onClick={() => void openDiff(entry)}
            title={`${statusLabel(entry.status)} — ${entry.path}`}
          >
            <span className={`git-status git-${statusClass(entry.status)}`}>
              {entry.status === "?" ? "U" : entry.status}
            </span>
            <span className="git-path">{entry.path}</span>
            {entry.staged && <span className="git-staged" title="Staged">S</span>}
          </div>
        ))}
      </div>
      <div className="git-commit-box">
        <textarea
          placeholder="Commit message…"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          rows={3}
        />
        <button
          className="primary-button"
          disabled={busy || !message.trim() || git.entries.length === 0}
          onClick={() => void commit()}
        >
          Commit (all)
        </button>
      </div>
      <div className="git-log">
        <div className="section-title">HISTORY</div>
        {log.length === 0 && <div className="empty-panel small">No commit history.</div>}
        {log.map((commit) => (
          <div className="git-log-entry" key={commit.hash} title={commit.message}>
            <span className="git-log-hash">{commit.hash}</span>
            <span className="git-log-message">{commit.message}</span>
            <span className="git-log-meta">
              {commit.author} · {commit.date}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
