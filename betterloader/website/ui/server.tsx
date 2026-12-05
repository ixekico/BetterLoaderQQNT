import { renderToString } from 'react-dom/server';
import { Site } from './site';
import { DirectoryPage } from './directory-page';
import type { SiteData } from './model';

export function renderSite(data: SiteData): string {
    return renderToString(<Site {...data} DirectoryView={DirectoryPage} />);
}
