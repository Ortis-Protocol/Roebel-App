const STORAGE_KEY = "ortis-lite:node";
export const DEFAULT_NODE_URL = import.meta.env.VITE_NODE_INDEX_URL ?? "https://index.roebel.app";

export function getNodeUrl(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_NODE_URL;
  } catch {
    return DEFAULT_NODE_URL;
  }
}

/** Point the client at another community's node. Reloads so no cached data survives. */
export function setNodeUrl(url: string | null): void {
  if (url) localStorage.setItem(STORAGE_KEY, url.replace(/\/+$/, ""));
  else localStorage.removeItem(STORAGE_KEY);
  location.reload();
}
