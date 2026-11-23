import { commands, defaultInvoke, type InstalledApp, type InvokeFn } from "../shared/ipc";

/** Optional local metadata (from manifests) merged onto Rust's installed list. */
export interface AppMeta {
  name?: string;
  version?: string;
}

export type AppMetaIndex = Record<string, AppMeta>;

/** Pure merge so it is trivially unit-testable. */
export function mergeWithMeta(apps: InstalledApp[], metaIndex: AppMetaIndex): InstalledApp[] {
  return apps.map((app) => ({ ...app, ...(metaIndex[app.id] ?? {}) }));
}

export async function listInstalledApps(
  invokeFn: InvokeFn = defaultInvoke,
  metaIndex?: AppMetaIndex,
): Promise<InstalledApp[]> {
  const apps = await commands.listApps(invokeFn);
  return metaIndex ? mergeWithMeta(apps, metaIndex) : apps;
}
