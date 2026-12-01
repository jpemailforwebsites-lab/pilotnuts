/** Hosts that may offer the preview-only test sign-in. Published apps never qualify. */

function hostName(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end > 0 ? trimmed.slice(0, end + 1) : trimmed;
  }
  return trimmed.split(":")[0] ?? "";
}

function listedHosts(host: string | null, forwardedHost: string | null): string[] {
  const raw = `${host ?? ""},${forwardedHost ?? ""}`;
  const names: string[] = [];
  for (const part of raw.split(",")) {
    const name = hostName(part);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export function isPublishedAppHost(hostname: string): boolean {
  const host = hostName(hostname);
  return host === "grok.me" || host.endsWith(".grok.me");
}

export function isSandboxPreviewHost(hostname: string): boolean {
  const host = hostName(hostname);
  return host === "grok-sandbox.com" || host.endsWith(".grok-sandbox.com");
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostName(hostname);
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

/**
 * True only for the live preview. A published `*.grok.me` host is always refused,
 * and so is any deployed app (`GROK_PROJECT_ID` set), even if a forwarded host
 * is spoofed to look like the sandbox.
 */
export function allowTestSignIn(input: {
  host: string | null;
  forwardedHost: string | null;
  deployed: boolean;
}): boolean {
  if (input.deployed) return false;
  const hosts = listedHosts(input.host, input.forwardedHost);
  if (hosts.length === 0) return false;
  if (hosts.some((host) => isPublishedAppHost(host))) return false;
  return hosts.some((host) => isSandboxPreviewHost(host) || isLoopbackHost(host));
}

/** Browser hostname. Published sites never show the button. */
export function showTestSignInButton(hostname: string): boolean {
  if (isPublishedAppHost(hostname)) return false;
  return isSandboxPreviewHost(hostname) || isLoopbackHost(hostname);
}
