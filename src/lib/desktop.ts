// Desktop installer links. Set VITE_DESKTOP_RELEASES_URL to your GitHub releases page,
// e.g. https://github.com/OWNER/REPO/releases/latest/download
export const releasesBase = (import.meta.env["VITE_DESKTOP_RELEASES_URL"] as string | undefined)?.replace(/\/$/, "") || "https://github.com/KitG12/ptzIP/releases/latest/download";
export const installers = {
  mac: releasesBase ? `${releasesBase}/ptzIP-mac.dmg` : "",
  win: releasesBase ? `${releasesBase}/ptzIP-win.exe` : "",
};
export type DesktopUpdate = { installed: string; latest: string; available: boolean; url: string; checkedAt: string; digest?: string };
export type InstalledUpdate = { file: string; verified: boolean; opened: boolean };
// Newer installers add the optional calls; older ones only have the token, version and update check.
export type DesktopBridge = {
  token: string;
  version: string;
  offline?: boolean;
  checkUpdates?: () => Promise<DesktopUpdate>;
  installUpdate?: () => Promise<InstalledUpdate>;
  onUpdateProgress?: (callback: (fraction: number) => void) => () => void;
  loadRigs?: () => Promise<string>;
  saveRigs?: (text: string) => Promise<boolean>;
};
export function desktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { ptzipDesktop?: DesktopBridge }).ptzipDesktop ?? null;
}
