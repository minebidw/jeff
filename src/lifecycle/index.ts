export { parseAppManifest, ManifestError } from "./manifest";
export { installApp } from "./install";
export type { InstallDeps, PhaseReporter } from "./install";
export { startApp, stopApp, uninstallApp } from "./runner";
export { listInstalledApps, mergeWithMeta } from "./registry";
export type { AppMeta, AppMetaIndex } from "./registry";
