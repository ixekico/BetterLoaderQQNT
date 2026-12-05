import type { MouseEventHandler } from 'react';
import { ArrowDownIcon, DownloadIcon } from 'lucide-react';
import BackgroundPaths from '@/components/kokonutui/background-paths';
import { Button, buttonVariants } from '@/components/ui/button';
import { Catalog } from './catalog';
import type { Content, Download } from './model';

type DirectoryProps = {
    content: Extract<Content, { kind: 'home' | 'catalog' }>;
    interactive: boolean;
    onBrowse: MouseEventHandler<HTMLAnchorElement>;
};

function Intro({ core, onBrowse }: Pick<DirectoryProps, 'onBrowse'> & { core: Download }) {
    return <div className="home-track">
        <section className="home-intro" aria-labelledby="home-title">
            <BackgroundPaths className="home-scene" count={21} spread={.86} angle={-7} speed={0}>
                <div className="page-width home-hero">
                    <div className="home-copy">
                        <h1 id="home-title">BetterLoader</h1>
                        <p>LiteLoaderQQNT 的独立维护分支。<br />在 QQ 设置里安装、启停和管理插件。</p>
                        <div className="home-actions">
                            <Button render={<a href={'downloads/' + core.filename} download />} nativeButton={false} role="link" size="lg" shape="pill">
                                <DownloadIcon aria-hidden />下载 BetterLoader</Button>
                            <a id="install" href="docs/install.html" className={buttonVariants({ variant: 'outline', size: 'lg', shape: 'pill' })}>安装指南</a>
                        </div>
                    </div>
                    <div className="home-visual">
                        <div className="home-preview" role="img" aria-label="BetterLoader 已安装插件管理界面示例，列表中可以单独启停插件" />
                    </div>
                </div>
            </BackgroundPaths>
            <div className="page-width home-bridge">
                <a href="#plugins" onClick={onBrowse}><ArrowDownIcon size={17} aria-hidden />浏览插件</a>
            </div>
        </section>
    </div>;
}

export function DirectoryPage({ content, interactive, onBrowse }: DirectoryProps) {
    const home = content.kind === 'home';
    const catalog = <Catalog rows={content.rows} categories={content.categories} interactive={interactive} home={home} />;
    return <>
        {home && <Intro core={content.core} onBrowse={onBrowse} />}
        {home ? <div className="home-directory-sheet">{catalog}</div> : catalog}
    </>;
}
