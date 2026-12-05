export interface Manifest { manifest_version: 4; slug: string; name: string; description: string; version: string; type?: 'extension' | 'theme' | 'framework'; authors: { name: string; link?: string }[]; platform: ('win32' | 'linux' | 'darwin')[]; icon?: string | null; thumb?: string | null; dependencies?: string[]; injects?: { main?: string | null; preload?: string | null; renderer?: string | null } }
export interface Plugin { manifest: Manifest; disabled: boolean; incompatible: boolean; status: 'ready' | 'disabled' | 'blocked' | 'incompatible' | 'error'; reason: string; runtimeErrors?: string[]; path: { plugin: string; data: string; injects: { main: string | null; preload: string | null; renderer: string | null } } }
interface PluginActions<Result> {
    install(file: string): Promise<boolean>;
    delete(slug: string, flags?: [boolean, boolean]): Result;
    disable(slug: string, undone?: boolean): Result;
    setEnabled(slug: string, enabled: boolean): Result;
    setGlobalEnabled(enabled: boolean): Result;
    rollback(slug: string): Result;
    cancel(slug: string): Result;
}
export interface Diagnostic {
    source: string;
    message: string;
    time: string;
}
export interface MainAPI {
 config: { get<T extends object>(slug: string, defaults?: T): T; set(slug: string, value: object): boolean; setAsync(slug: string, value: object): Promise<boolean> };
 plugin: PluginActions<boolean>;
 openExternal(url: string): Promise<void>; openPath(path: string): Promise<boolean>;
 ipc: { handle(slug: string, handlers: Record<string, (event: unknown, ...args: unknown[]) => unknown>): void };
 diagnostics: { report(error: Error, source: string): void; list(): Diagnostic[] };
 host: { isTrusted(event: unknown): boolean };
}
export interface Catalog { schemaVersion: 1; communityCount: number; plugins: { id: string; name: string; slug?: string; version?: string; repo: string; source: string; status: string; maintained: boolean }[] }
export interface MarketEntry {
    slug: string; name: string; version: string; description: string; category: string;
    variantOf?: string;
    platform: Manifest['platform']; dependencies: string[]; authors: string[]; bytes: number; sha256: string;
}
export interface RendererAPI {
 diagnostics: { report(slug: string, phase: 'preload' | 'renderer', message: string): Promise<boolean> };
 config: { get<T extends object>(slug: string, defaults?: T): Promise<T>; set(slug: string, value: object): Promise<boolean>; setAsync(slug: string, value: object): Promise<boolean> };
 plugin: PluginActions<Promise<boolean>> & { chooseInstall(): Promise<{ slug: string; version: string; restartRequired: true } | null>; reload(): Promise<boolean | { restartRequired: string[] }> };
 catalog: { list(): Promise<Catalog> };
 market: {
    list(): Promise<{ plugins: MarketEntry[]; categories: string[]; submissionURL: string | null; warning: string }>;
    install(slug: string, digest: string): Promise<{ slug: string; version: string; restartRequired: true }>;
 };
 openExternal(url: string): Promise<void>; openPath(path: string): Promise<boolean>; status(): Promise<Status>;
}
export interface Environment<API = RendererAPI> { path: { root: string; profile: string; data: string; plugins: string }; versions: { liteloader: string; qqnt: string; electron: string; node: string; chrome: string }; os: { platform: string }; plugins: Record<string, Plugin>; pluginOrder: string[]; api: API }
export type PendingOperation = (
    | { type: 'install'; stage: string; version?: string; installOnly?: boolean; dependencies?: string[]; autoDependency?: boolean }
    | { type: 'remove'; plugin: boolean; data: boolean }
    | { type: 'rollback'; backup: string }
) & { phase?: 'prepared'; destinationName?: string; recoveryBackup?: string; hadOriginal?: boolean };

export interface Status extends Omit<Environment, 'api'> {
    package: { liteloader: Record<string, unknown>; qqnt: Record<string, unknown> };
    metrics: { initializationMs: number } | null;
    safeMode: boolean;
    config: { enable_plugins: boolean; disabled_plugins: string[]; [key: string]: unknown };
    diagnostics: Diagnostic[];
    operations: {
        pending: Record<string, PendingOperation>;
        backups: Record<string, string>;
        errors: { slug: string; message: string }[];
    };
}
export interface RendererHooks { onSettingWindowCreated?(view: HTMLElement): void | Promise<void>; onVueComponentMount?(component: unknown): void; onVueComponentUnmount?(component: unknown): void }
export interface MainHooks { onBrowserWindowCreating?(target: unknown, args: unknown[], newTarget: unknown): void; onBrowserWindowCreated?(window: unknown): void }
declare global { const LiteLoader: Environment<RendererAPI>; }
