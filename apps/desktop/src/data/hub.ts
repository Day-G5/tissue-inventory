import { invoke } from "@tauri-apps/api/core";
import type { Database } from "./db.js";
import { isTauri } from "./db.js";
import { getState, setState } from "./settings.js";
import { DEFAULT_API_URL, DEFAULT_DEVICE_TOKEN } from "../config.js";

export const HUB_PORT = 8787;

async function localDbPath(db: Database): Promise<string> {
  const rows = await db.select<{ name: string; file: string }[]>("PRAGMA database_list");
  const p = rows.find((r) => r.name === "main")?.file ?? "";
  if (!p) throw new Error("Could not resolve the local database path.");
  return p;
}

async function hubToken(db: Database): Promise<string> {
  return ((await getState(db, "device_token")) ?? DEFAULT_DEVICE_TOKEN).trim();
}

/** Where the hub bridges shop data to (and pulls cloud changes from). */
export async function getCloudUrl(db: Database): Promise<string> {
  return ((await getState(db, "cloud_url")) ?? DEFAULT_API_URL).trim().replace(/\/+$/, "");
}
export async function setCloudUrl(db: Database, url: string): Promise<void> {
  await setState(db, "cloud_url", url.trim().replace(/\/+$/, ""));
}

/** Make this device the hub: start the embedded server, remember the choice so it
 *  auto-starts on the next launch, and point this device's OWN sync at the cloud
 *  so it bridges the shop's LAN data up (and pulls cloud changes down). Shop
 *  laptops keep pointing at this hub over the LAN; only the hub talks to cloud. */
export async function enableHub(db: Database): Promise<string> {
  const url = await invoke<string>("hub_start", {
    port: HUB_PORT, dbPath: await localDbPath(db), token: await hubToken(db),
  });
  await setState(db, "is_hub", "1");
  await setState(db, "api_url", await getCloudUrl(db));
  return url;
}

export async function disableHub(db: Database): Promise<void> {
  await invoke("hub_stop");
  await setState(db, "is_hub", "0");
}

/** On launch, if this device was the hub last time, start it again automatically
 *  (so the always-on shop PC resumes hosting after a reboot — no admin needed). */
export async function startHubIfConfigured(db: Database): Promise<void> {
  if (!isTauri()) return;
  if ((await getState(db, "is_hub")) !== "1") return;
  try {
    await invoke<string>("hub_start", {
      port: HUB_PORT, dbPath: await localDbPath(db), token: await hubToken(db),
    });
  } catch (e) {
    console.error("hub auto-start failed:", e);
  }
}

export async function isHubEnabled(db: Database): Promise<boolean> {
  return (await getState(db, "is_hub")) === "1";
}

export async function hubRunning(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>("hub_running");
}

export async function lanIp(): Promise<string> {
  return invoke<string>("lan_ip");
}

/** Browse the LAN for an advertised hub. Returns its URL, or null if none found. */
export async function discoverHub(timeoutMs = 4000): Promise<string | null> {
  if (!isTauri()) return null;
  const url = await invoke<string>("discover_hub", { timeoutMs });
  return url ? url : null;
}
