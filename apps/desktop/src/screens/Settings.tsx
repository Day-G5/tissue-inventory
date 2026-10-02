import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Database } from "../data/db.js";
import { isTauri } from "../data/db.js";
import { getState, setState } from "../data/settings.js";
import { DEFAULT_API_URL, DEFAULT_DEVICE_TOKEN } from "../config.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { errorText } from "../lib/err.js";

const HUB_PORT = 8787;

export function Settings({ db }: { db: Database }) {
  const [apiUrl, setApiUrl] = useState("");
  const [token, setToken] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hubRunning, setHubRunning] = useState(false);
  const [hubUrl, setHubUrl] = useState("");
  const [hubBusy, setHubBusy] = useState(false);
  const { toasts, push, dismiss } = useToasts();

  useEffect(() => {
    (async () => {
      setApiUrl((await getState(db, "api_url")) ?? DEFAULT_API_URL);
      setToken((await getState(db, "device_token")) ?? DEFAULT_DEVICE_TOKEN);
      if (isTauri()) {
        setHubRunning(await invoke<boolean>("hub_running"));
        setHubUrl(`http://${await invoke<string>("lan_ip")}:${HUB_PORT}`);
      }
      setLoaded(true);
    })().catch((e) => push("error", errorText(e)));
  }, []);

  async function toggleHub() {
    setHubBusy(true);
    try {
      if (hubRunning) {
        await invoke("hub_stop");
        setHubRunning(false);
        push("success", "Hub stopped on this device.");
      } else {
        const rows = await db.select<{ name: string; file: string }[]>("PRAGMA database_list");
        const dbPath = rows.find((r) => r.name === "main")?.file ?? "";
        if (!dbPath) throw new Error("Could not resolve the local database path.");
        const url = await invoke<string>("hub_start", { port: HUB_PORT, dbPath, token: token.trim() });
        setHubUrl(url);
        setHubRunning(true);
        // This device now serves itself: point its own sync at the local hub so
        // its data flows through the same path and its outbox drains.
        const localUrl = `http://localhost:${HUB_PORT}`;
        await setState(db, "api_url", localUrl);
        setApiUrl(localUrl);
        push("success", `Hub running at ${url}. This device now syncs to its own hub.`);
      }
    } catch (e) {
      push("error", errorText(e));
    } finally {
      setHubBusy(false);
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
      </div>

      <p className="text-sm text-gray-500">
        Point this laptop at the sync hub. On the shop network, use the always-on laptop&apos;s
        address, e.g. <code className="rounded bg-gray-100 px-1">http://192.168.1.50:8787</code>.
        For the online hub, use the Worker URL. The device token must match the hub&apos;s.
      </p>

      <div className="rounded-xl bg-white p-5 shadow">
        <label className="mb-1 block text-sm font-medium">Hub address (API URL)</label>
        <input
          className="mb-4 w-full rounded border px-3 py-2"
          value={apiUrl}
          onChange={(e) => { setApiUrl(e.target.value); setTestResult(null); }}
          placeholder="http://192.168.1.50:8787"
          autoCapitalize="none"
          spellCheck={false}
          disabled={!loaded}
        />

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

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
