import { hydrateRoot } from 'react-dom/client';
import type { DirectoryPage } from './directory-page';
import type { SiteData } from './model';
import { Site } from './site';

export function hydrate(DirectoryView?: typeof DirectoryPage) {
    const data: SiteData = JSON.parse(document.getElementById('page-data')!.textContent!);
    hydrateRoot(document.getElementById('app')!, <Site {...data} DirectoryView={DirectoryView} />);
}
