import { useEffect, useState } from "react";
import type { Database } from "../data/db.js";
import { isTauri } from "../data/db.js";
import { getState, setState } from "../data/settings.js";
import { lastSyncError, pendingCount, stuckReasons, requestSync } from "../data/sync.js";
import {
  enableHub, disableHub, discoverHub, hubRunning as hubRunningCmd, lanIp, HUB_PORT,
  getCloudUrl, setCloudUrl,
} from "../data/hub.js";
import { DEFAULT_API_URL, DEFAULT_DEVICE_TOKEN } from "../config.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { errorText } from "../lib/err.js";

interface Stuck { entity: string; reason: string; attempts: number }

export function Settings({ db, onHubChange }: { db: Database; onHubChange?: (running: boolean) => void }) {
  const [apiUrl, setApiUrl] = useState("");
  const [token, setToken] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hubRunning, setHubRunning] = useState(false);
  const [hubUrl, setHubUrl] = useState("");
  const [cloudUrl, setCloudUrlState] = useState("");
  const [hubBusy, setHubBusy] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [pending, setPending] = useState(0);
  const [syncErr, setSyncErr] = useState("");
  const [stuck, setStuck] = useState<Stuck[]>([]);
  const { toasts, push, dismiss } = useToasts();

  async function refreshStatus() {
    setPending(await pendingCount(db));
    setSyncErr(await lastSyncError(db));
    setStuck(await stuckReasons(db));
  }

  useEffect(() => {
    (async () => {
      setApiUrl((await getState(db, "api_url")) ?? DEFAULT_API_URL);
      setToken((await getState(db, "device_token")) ?? DEFAULT_DEVICE_TOKEN);
      setCloudUrlState(await getCloudUrl(db));
      if (isTauri()) {
        setHubRunning(await hubRunningCmd());
        setHubUrl(`http://${await lanIp()}:${HUB_PORT}`);
      }
      await refreshStatus();
      setLoaded(true);
    })().catch((e) => push("error", errorText(e)));
    const t = setInterval(() => { refreshStatus().catch(() => {}); }, 3000);
    return () => clearInterval(t);
  }, []);

  async function toggleHub() {
    setHubBusy(true);
    try {
      if (hubRunning) {
        await disableHub(db);
        setHubRunning(false);
        onHubChange?.(false);
        push("success", "Hub stopped on this device.");
      } else {
        // Persist the device token + cloud address first; the hub shares the
        // token with clients and bridges shop data up to the cloud address.
        await setState(db, "device_token", token.trim());
        await setCloudUrl(db, cloudUrl);
        const url = await enableHub(db);
        setHubUrl(url);
        setHubRunning(true);
        onHubChange?.(true);
        setApiUrl(await getCloudUrl(db));
        push("success", `Hub running at ${url}. Bridging to the cloud; restarts automatically on launch.`);
      }
    } catch (e) {
      push("error", errorText(e));
    } finally {
      setHubBusy(false);
    }
  }

  async function findHub() {
    setDiscovering(true); setTestResult(null);
    try {
      const url = await discoverHub(5000);
      if (url) {
        setApiUrl(url);
        await setState(db, "api_url", url);
        push("success", `Found hub at ${url} — saved.`);
      } else {
        push("error", "No hub found on this network. Make sure the hub device is on and its app is open.");
      }
    } catch (e) {
      push("error", errorText(e));
    } finally {
      setDiscovering(false);
    }
  }

  const cleanUrl = apiUrl.trim().replace(/\/+$/, "");

  async function testConn() {
    setTesting(true); setTestResult(null);
    try {
      const res = await fetch(`${cleanUrl}/health`);
      setTestResult(res.ok ? "✓ Connected — hub is reachable." : `✗ Hub responded with HTTP ${res.status}.`);
    } catch (e) {
      setTestResult(`✗ Could not reach the hub (${errorText(e)}).`);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    try {
      await setState(db, "api_url", cleanUrl);
      await setState(db, "device_token", token.trim());
      push("success", "Saved. New sync target takes effect on the next sync cycle.");
    } catch (e) {
      push("error", errorText(e));
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h2 className="text-xl font-bold text-brand">Sync settings</h2>

      {/* This device as the LAN hub */}
      <div className="rounded-xl border border-brand/30 bg-brand/5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium text-brand">This device as the hub</p>
            <p className="text-sm text-gray-500">
              Run the shop&apos;s sync hub here (the always-on laptop). Other devices point at this address.
            </p>
          </div>
          <button
            onClick={toggleHub}
            disabled={hubBusy || !loaded}
            className={"rounded px-4 py-2 text-sm font-medium text-white disabled:opacity-50 " + (hubRunning ? "bg-red-600 hover:bg-red-700" : "bg-brand hover:bg-brand-light")}
          >
            {hubBusy ? "…" : hubRunning ? "Stop hub" : "Start hub on this device"}
          </button>
        </div>
        {hubRunning && (
          <p className="mt-3 rounded bg-white p-2 text-sm">
            Hub running. On the other devices, set the hub address to{" "}
            <code className="rounded bg-gray-100 px-1 font-mono">{hubUrl}</code>
          </p>
        )}

        <label className="mb-1 mt-4 block text-sm font-medium">Cloud address (the hub bridges shop data here)</label>
        <div className="flex gap-2">
          <input
            className="w-full rounded border px-3 py-2 text-sm"
            value={cloudUrl}
            onChange={(e) => setCloudUrlState(e.target.value)}
            placeholder="https://tissue-sync-worker…workers.dev"
            autoCapitalize="none"
            spellCheck={false}
            disabled={!loaded}
          />
          {hubRunning && (
            <button
              onClick={async () => {
                try {
                  await setCloudUrl(db, cloudUrl);
                  await setState(db, "api_url", await getCloudUrl(db));
                  setApiUrl(await getCloudUrl(db));
                  requestSync();
                  push("success", "Cloud address saved.");
                } catch (e) { push("error", errorText(e)); }
              }}
              className="shrink-0 rounded border border-brand px-3 py-2 text-sm text-brand hover:bg-brand hover:text-white"
            >
              Save
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-gray-400">
          Shop laptops sync to this hub over the LAN (fast, offline). Only the hub talks to the cloud — when the internet is up.
        </p>
      </div>

      <p className="text-sm text-gray-500">
        Point this laptop at the sync hub. On the shop network, use the always-on laptop&apos;s
        address, e.g. <code className="rounded bg-gray-100 px-1">http://192.168.1.50:8787</code>.
        For the online hub, use the Worker URL. The device token must match the hub&apos;s.
      </p>

      <div className="rounded-xl bg-white p-5 shadow">
        <div className="mb-1 flex items-center justify-between">
          <label className="block text-sm font-medium">This device syncs to</label>
          {isTauri() && (
            <button
              onClick={findHub}
              disabled={discovering || hubRunning}
              className="rounded border border-brand px-2 py-1 text-xs text-brand hover:bg-brand hover:text-white disabled:opacity-50"
              title={hubRunning ? "This device is the hub" : "Search the network for the hub"}
            >
              {discovering ? "Searching…" : "Find hub on network"}
            </button>
          )}
        </div>
        <input
          className="mb-1 w-full rounded border px-3 py-2"
          value={apiUrl}
          onChange={(e) => { setApiUrl(e.target.value); setTestResult(null); }}
          placeholder="http://192.168.1.50:8787"
          autoCapitalize="none"
          spellCheck={false}
          disabled={!loaded || hubRunning}
        />
        <p className="mb-4 text-xs text-gray-400">
          {hubRunning
            ? "Managed automatically — while this device is the hub it syncs to the cloud (set above)."
            : "A shop laptop points here at the LAN hub. Use “Find hub on network”, or the hub laptop’s address."}
        </p>

        <label className="mb-1 block text-sm font-medium">Device token</label>
        <input
          className="mb-4 w-full rounded border px-3 py-2 font-mono text-sm"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="shared sync token"
          autoCapitalize="none"
          spellCheck={false}
          disabled={!loaded}
        />

        <div className="flex items-center gap-3">
          <button onClick={testConn} disabled={testing || !cleanUrl} className="rounded border border-brand px-4 py-2 text-sm text-brand hover:bg-brand hover:text-white disabled:opacity-50">
            {testing ? "Testing…" : "Test connection"}
          </button>
          <button onClick={save} disabled={!loaded} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-50">
            Save
          </button>
          {testResult && <span className={"text-sm " + (testResult.startsWith("✓") ? "text-green-700" : "text-red-600")}>{testResult}</span>}
        </div>
      </div>

      {/* Sync status & diagnostics */}
      <div className="rounded-xl bg-white p-5 shadow">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold text-brand">Sync status</h3>
          <button
            onClick={() => { requestSync(); setTimeout(() => refreshStatus().catch(() => {}), 600); }}
            className="rounded border border-brand px-3 py-1.5 text-sm text-brand hover:bg-brand hover:text-white"
          >
            Sync now
          </button>
        </div>

        <p className="text-sm">
          <span className="text-gray-500">Waiting to sync: </span>
          <span className={pending > 0 ? "font-semibold text-amber-700" : "font-semibold text-green-700"}>
            {pending} item{pending === 1 ? "" : "s"}
          </span>
        </p>

        {syncErr ? (
          <p className="mt-2 rounded bg-red-50 p-2 text-sm text-red-700">⚠ {syncErr}</p>
        ) : (
          pending === 0 && <p className="mt-2 text-sm text-green-700">✓ Everything is synced.</p>
        )}

        {stuck.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-sm font-medium text-gray-600">Items the hub rejected:</p>
            <ul className="space-y-1 text-xs">
              {stuck.map((srow, idx) => (
                <li key={idx} className="flex gap-2 rounded bg-gray-50 px-2 py-1">
                  <span className="shrink-0 rounded bg-gray-200 px-1 font-mono">{srow.entity}</span>
                  <span className="min-w-0 flex-1 break-words text-red-600">{srow.reason || "(no reason returned)"}</span>
                  <span className="shrink-0 text-gray-400">×{srow.attempts}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
