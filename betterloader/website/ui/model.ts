export type Book = { title: string; page: string; outline: { label: string; anchor: string }[] };
export type Download = { filename: string; bytes: number; version: string };
export type Category = { id: string; label: string };
export type Listing = {
    id: string; name: string; version?: string; platforms: string[];
    maintained: boolean; featured: number; searchText: string;
    categoryId: string; category: string; summary: string;
};
export type Plugin = {
    id: string; name: string; slug?: string; summary: string; description?: string; version?: string;
    maintained: boolean; marketName?: string; marketReason?: string; featuredArchive?: string; status: string; platforms?: string[]; license?: string;
    category?: string; entrypoints?: string[]; dependencies: { slug: string; id?: string }[];
    scopedPorts: { name:string; description:string }[];
    variants: { id: string; version?: string; maintained: boolean }[]; maintainedSource?: string;
    authors?: (string | { name: string })[]; repo?: string; source?: string; sha?: string; note?: string;
    delivery?: { kind?: 'source' | 'release'; url?: string };
    pack?: { sourceUrl?: string; inputBytes: number };
};
type DirectoryData = { rows: Listing[]; categories: Category[] };
export type Content =
    | ({ kind: 'home'; core: Download } & DirectoryData)
    | ({ kind: 'catalog' } & DirectoryData)
    | { kind: 'plugin'; item: Plugin; local?: Download }
    | { kind: 'book'; book: Book; article: string };
export type SiteData = { base: string; brandUrl: string; books: Book[]; sourceFile?: string; repositoryUrl: string; content: Content };

export const platformNames: Record<string,string> = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };
export const statusNames: Record<string,string> = {
    reviewed: '清单已检查', pending: '待检查', unavailable: '缺少清单', incompatible: '清单不兼容'
};
export const systems = (platforms: string[] = []) => platforms.map(os => platformNames[os] || os).join('、') || '未声明';
export const fileSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toLocaleString('zh-CN', { maximumFractionDigits: 1 })} KiB`;
