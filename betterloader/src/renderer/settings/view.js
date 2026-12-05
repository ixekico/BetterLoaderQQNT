// Static settings shell and Reicon glyphs, loaded with the settings module.
export default `
<div class="workspace">
    <div class="topbar">
        <div role="tablist" aria-label="插件管理" class="tabs">
            <button type="button" role="tab" id="installed-tab" aria-controls="installed" aria-selected="true">已安装</button>
            <button type="button" role="tab" id="market-tab" aria-controls="market" aria-selected="false" tabindex="-1">插件市场</button>
            <button type="button" role="tab" id="diagnostics-tab" aria-controls="diagnostics" aria-selected="false" tabindex="-1">诊断与恢复</button>
        </div>
        <div class="top-actions">
            <button class="button secondary" type="button" id="reload-plugins" data-glyph="refresh" disabled>重载插件</button>
            <button class="button primary" type="button" id="install" data-glyph="add" disabled>安装本地插件</button>
        </div>
    </div>
    <div class="feedback" role="status" aria-live="polite" hidden></div>
    <div class="load-state" id="loading" role="status">正在读取插件状态…</div>
    <button id="retry" type="button" class="button" hidden>重新读取</button>

    <section role="tabpanel" id="installed" aria-labelledby="installed-tab" hidden>
        <setting-panel class="surface preference">
            <span class="tile" data-glyph="settings" aria-hidden="true"></span>
            <div class="stretch"><h2>全局加载</h2><p class="muted" id="load-hint"></p></div>
            <button class="switch-control" id="global-switch" type="button" role="switch" aria-checked="false" aria-label="全局加载" aria-describedby="load-hint">
                <span class="switch-label"></span><setting-switch aria-hidden="true"></setting-switch>
            </button>
        </setting-panel>
        <div class="section-head">
            <h2>本机插件 <span class="count" data-count></span></h2>
            <label class="search" data-glyph="search"><input type="search" aria-label="搜索已安装插件" placeholder="搜索已安装插件"></label>
        </div>
        <div data-list></div>
    </section>

    <section role="tabpanel" id="market" aria-labelledby="market-tab" hidden>
        <div class="section-head">
            <h2 aria-live="polite" aria-atomic="true">浏览插件 <span class="count" data-count></span></h2>
            <label class="search" data-glyph="search"><input type="search" aria-label="搜索市场插件" placeholder="搜索插件或分类"></label>
        </div>
        <div class="market-categories" role="group" aria-label="插件分类" id="market-categories" hidden></div>
        <p class="muted" id="market-message" role="status" hidden></p>
        <div data-list></div>
        <button type="button" class="button quiet" id="market-refresh" data-glyph="refresh">刷新市场</button>
    </section>

    <section role="tabpanel" id="diagnostics" aria-labelledby="diagnostics-tab" hidden>
        <setting-panel class="surface health">
            <span class="health-icon" aria-hidden="true"></span>
            <div class="stretch"><h2 id="health-title"></h2><p class="muted" id="health-detail"></p></div>
            <button id="refresh" class="button quiet" type="button" data-glyph="refresh">刷新</button>
        </setting-panel>
        <section id="pending-section" hidden><h3>待生效操作</h3><div class="surface list" id="pending-list"></div></section>
        <section id="log-section" hidden><h3>诊断记录</h3><div class="surface" id="log-list"></div></section>
        <section><h3>运行环境</h3><dl class="surface versions"></dl></section>
        <section><h3>恢复工具</h3>
            <setting-panel class="surface recovery">
                <button id="open-profile" type="button" class="tool-row" aria-label="打开数据目录">
                    <span class="tool-icon" data-glyph="folder" aria-hidden="true"></span>
                    <span class="stretch"><strong>打开数据目录</strong><span class="muted path"></span></span>
                    <span class="trailing" data-glyph="out" aria-hidden="true"></span>
                </button>
                <details>
                    <summary class="tool-row">
                        <span class="tool-icon" data-glyph="shield" aria-hidden="true"></span>
                        <strong class="stretch">安全模式</strong><span class="muted" id="safe-state"></span>
                        <span class="trailing caret" data-glyph="down" aria-hidden="true"></span>
                    </summary>
                    <p class="instruction">退出 QQ，设置 <code>BETTERLOADER_SAFE_MODE=1</code> 后启动，即可跳过插件和待办操作。恢复正常启动前清除该变量。</p>
                </details>
            </setting-panel>
        </section>
    </section>
    <!-- Reicon 1.2.5 (shipped SVG subset)
MIT License

Copyright (c) 2025 REICON
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
-->
    <template id="glyphs">
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="add" aria-hidden="true" focusable="false"><path d="M6 12H18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 18V6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="search" aria-hidden="true" focusable="false"><path fill-rule="evenodd" clip-rule="evenodd" d="M11 2.75C6.44365 2.75 2.75 6.44365 2.75 11C2.75 15.5563 6.44365 19.25 11 19.25C15.5563 19.25 19.25 15.5563 19.25 11C19.25 6.44365 15.5563 2.75 11 2.75ZM1.25 11C1.25 5.61522 5.61522 1.25 11 1.25C16.3848 1.25 20.75 5.61522 20.75 11C20.75 16.3848 16.3848 20.75 11 20.75C5.61522 20.75 1.25 16.3848 1.25 11ZM20.1579 19.7511C19.9264 19.7335 19.7335 19.9264 19.7511 20.1579C19.7514 20.1592 19.7553 20.1848 19.7746 20.2573C19.7974 20.3424 19.8312 20.4554 19.8828 20.6277C19.9301 20.7857 19.9609 20.8881 19.9862 20.9641C20.0121 21.0419 20.021 21.0568 20.0171 21.0496C20.1225 21.2465 20.3745 21.31 20.5607 21.1867C20.5538 21.1912 20.5688 21.1824 20.6284 21.1261C20.6868 21.0712 20.7624 20.9957 20.8791 20.8791C20.9957 20.7624 21.0712 20.6868 21.1261 20.6284C21.1727 20.579 21.1868 20.5602 21.1877 20.5592C21.3093 20.3736 21.2463 20.1236 21.0511 20.018C21.0499 20.0175 21.0287 20.0077 20.9641 19.9862C20.8881 19.9609 20.7857 19.9301 20.6277 19.8828C20.4554 19.8312 20.3424 19.7974 20.2573 19.7746C20.1848 19.7553 20.1591 19.7514 20.1579 19.7511ZM18.2564 20.2833C18.1612 19.1267 19.1267 18.1612 20.2833 18.2564C20.4833 18.2728 20.7251 18.3457 20.9862 18.4242C21.0101 18.4314 21.0341 18.4387 21.0583 18.4459C21.0801 18.4524 21.1018 18.4589 21.1234 18.4654C21.3632 18.5369 21.5881 18.604 21.7576 18.6948C22.7335 19.2173 23.0485 20.4659 22.4373 21.3889C22.3312 21.5492 22.165 21.715 21.9878 21.8917C21.9719 21.9076 21.9558 21.9236 21.9397 21.9397C21.9236 21.9558 21.9076 21.9719 21.8917 21.9878C21.7149 22.165 21.5492 22.3312 21.3889 22.4373C20.4659 23.0485 19.2173 22.7335 18.6948 21.7576C18.604 21.5881 18.5369 21.3632 18.4654 21.1234C18.4589 21.1018 18.4524 21.0801 18.4459 21.0583C18.4387 21.0341 18.4314 21.0101 18.4242 20.9862C18.3457 20.7252 18.2728 20.4833 18.2564 20.2833Z" fill="currentColor"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="settings" aria-hidden="true" focusable="false"><path d="M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z" stroke="currentColor" stroke-width="1.6" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 12.8799V11.1199C2 10.0799 2.85 9.21994 3.9 9.21994C5.71 9.21994 6.45 7.93994 5.54 6.36994C5.02 5.46994 5.33 4.29994 6.24 3.77994L7.97 2.78994C8.76 2.31994 9.78 2.59994 10.25 3.38994L10.36 3.57994C11.26 5.14994 12.74 5.14994 13.65 3.57994L13.76 3.38994C14.23 2.59994 15.25 2.31994 16.04 2.78994L17.77 3.77994C18.68 4.29994 18.99 5.46994 18.47 6.36994C17.56 7.93994 18.3 9.21994 20.11 9.21994C21.15 9.21994 22.01 10.0699 22.01 11.1199V12.8799C22.01 13.9199 21.16 14.7799 20.11 14.7799C18.3 14.7799 17.56 16.0599 18.47 17.6299C18.99 18.5399 18.68 19.6999 17.77 20.2199L16.04 21.2099C15.25 21.6799 14.23 21.3999 13.76 20.6099L13.65 20.4199C12.75 18.8499 11.27 18.8499 10.36 20.4199L10.25 20.6099C9.78 21.3999 8.76 21.6799 7.97 21.2099L6.24 20.2199C5.33 19.6999 5.02 18.5299 5.54 17.6299C6.45 16.0599 5.71 14.7799 3.9 14.7799C2.85 14.7799 2 13.9199 2 12.8799Z" stroke="currentColor" stroke-width="1.6" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="refresh" aria-hidden="true" focusable="false"><path d="M 11.3333 17 L 14.3333 19.9999 L 11.3333 22.9999" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"></path> <path d="M 6.2067 6.0067 C 4.6365 7.5217 3.6667 9.6478 3.6667 12 C 3.6667 16.6026 7.4 20.3333 12 20.3333 C 12.8 20.3333 13.56 20.2213 14.2933 20.0133" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"></path> <path d="M 12.6666 7 L 9.6666 4 L 12.6666 1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"></path> <path d="M 17.7925 17.9916 C 19.3528 16.4766 20.3333 14.3512 20.3333 12 C 20.3333 7.3973 16.6 3.6667 12 3.6667 C 11.2267 3.6667 10.48 3.7719 9.7733 3.9679" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"></path></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="folder" aria-hidden="true" focusable="false"><path fill-rule="evenodd" clip-rule="evenodd" d="M7.87879 1.25001C7.90541 1.25001 7.93242 1.25002 7.95982 1.25002C7.971 1.25002 7.98203 1.25002 7.99292 1.25002C8.27064 1.24999 8.45617 1.24998 8.63798 1.26592C9.41877 1.33437 10.1645 1.62224 10.777 2.09821C10.9198 2.20917 11.053 2.33408 11.2482 2.51709L11.2728 2.54018L11.713 2.95287C12.395 3.59227 12.6379 3.81125 12.9166 3.95661C13.082 4.0429 13.2583 4.11144 13.4419 4.16053C13.7546 4.24409 14.0998 4.25002 15.0628 4.25002L15.4086 4.25002C16.4217 4.25 17.2481 4.24998 17.9042 4.32731C18.5851 4.40757 19.1866 4.58062 19.6884 5.00374C19.7714 5.07373 19.8506 5.14796 19.9257 5.22617C20.3856 5.70563 20.5781 6.28918 20.6664 6.9475C20.7501 7.57129 20.75 8.35367 20.75 9.29669V11.3288C20.9639 11.5453 21.1507 11.7879 21.3064 12.051C21.7052 12.7249 21.7874 13.4837 21.7365 14.3501C21.687 15.1947 21.5018 16.2485 21.2703 17.5665L21.2551 17.6526C21.0892 18.5972 20.955 19.3614 20.7845 19.9677C20.6079 20.5956 20.374 21.1273 19.9657 21.5725C19.7721 21.7835 19.5551 21.971 19.3188 22.1311C18.8173 22.4708 18.2616 22.6162 17.6254 22.6845C17.0148 22.75 16.261 22.75 15.3362 22.75H8.66387C7.73899 22.75 6.98526 22.75 6.37465 22.6845C5.73841 22.6162 5.18271 22.4708 4.68122 22.1311C4.4449 21.971 4.22791 21.7835 4.03438 21.5725C3.62604 21.1273 3.39215 20.5956 3.21558 19.9677C3.04508 19.3613 2.91084 18.5972 2.74489 17.6525L2.72976 17.5664C2.49822 16.2485 2.31308 15.1947 2.2635 14.3501C2.21264 13.4837 2.29483 12.7249 2.69367 12.051C2.84938 11.7879 3.03619 11.5453 3.25002 11.3288V5.71233C3.25002 5.68337 3.25001 5.65484 3.25001 5.62672C3.24984 5.04761 3.24973 4.6462 3.32024 4.29584C3.63017 2.75585 4.90258 1.59182 6.4761 1.3135C6.83606 1.24982 7.25062 1.2499 7.87879 1.25001ZM4.75002 10.4912C4.99046 10.4287 5.2437 10.384 5.50912 10.3511C6.3253 10.25 7.36395 10.25 8.65443 10.25H15.3456C16.6361 10.25 17.6747 10.25 18.4909 10.3511C18.7563 10.384 19.0096 10.4287 19.25 10.4912V9.34845C19.25 8.34037 19.2484 7.65926 19.1797 7.14687C19.1141 6.65764 18.9988 6.42679 18.8432 6.26461C18.805 6.22478 18.7644 6.18667 18.7215 6.15049C18.5389 5.99652 18.2717 5.88101 17.7286 5.817C17.1707 5.75124 16.4331 5.75002 15.3617 5.75002H15.0628C15.0292 5.75002 14.9961 5.75003 14.9635 5.75004C14.1359 5.75025 13.5813 5.75039 13.0547 5.60967C12.7659 5.5325 12.4867 5.4242 12.2229 5.28657C11.7396 5.03451 11.3423 4.66182 10.7589 4.11455C10.7353 4.09238 10.7113 4.06992 10.6871 4.04717L10.2469 3.63448C10.0181 3.42006 9.93773 3.34569 9.85655 3.2826C9.47793 2.98835 9.00792 2.8041 8.50698 2.76018C8.39863 2.75069 8.28224 2.75002 7.95982 2.75002C7.22173 2.75002 6.95025 2.75291 6.73736 2.79057C5.72196 2.97017 4.9693 3.70465 4.79076 4.59178C4.75373 4.77576 4.75002 5.01416 4.75002 5.71233V10.4912ZM5.69359 11.8397C4.99602 11.9262 4.63636 12.0845 4.38843 12.3139C4.23167 12.4589 4.09544 12.6276 3.98453 12.815C3.80529 13.1179 3.71773 13.5265 3.76093 14.2622C3.80482 15.0099 3.9737 15.978 4.21545 17.3541C4.38984 18.3468 4.51189 19.0364 4.65958 19.5616C4.80352 20.0735 4.95305 20.355 5.13978 20.5585C5.25505 20.6842 5.38354 20.7951 5.52248 20.8892C5.74416 21.0394 6.0301 21.1389 6.53475 21.1931C7.05594 21.249 7.72897 21.25 8.70533 21.25H15.2947C16.2711 21.25 16.9441 21.249 17.4653 21.1931C17.9699 21.1389 18.2559 21.0394 18.4776 20.8892C18.6165 20.7951 18.745 20.6842 18.8603 20.5585C19.047 20.355 19.1965 20.0735 19.3405 19.5616C19.4882 19.0364 19.6102 18.3468 19.7846 17.3541C20.0263 15.978 20.1952 15.0099 20.2391 14.2622C20.2823 13.5265 20.1948 13.1179 20.0155 12.815C19.9046 12.6276 19.7684 12.4589 19.6116 12.3139C19.3637 12.0845 19.004 11.9262 18.3064 11.8397C17.5934 11.7514 16.648 11.75 15.2947 11.75H8.70533C7.35202 11.75 6.40669 11.7514 5.69359 11.8397ZM9.25002 17C9.25002 16.5858 9.58581 16.25 10 16.25H14C14.4142 16.25 14.75 16.5858 14.75 17C14.75 17.4142 14.4142 17.75 14 17.75H10C9.58581 17.75 9.25002 17.4142 9.25002 17Z" fill="currentColor"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="shield" aria-hidden="true" focusable="false"><path d="M10.49 2.23006L5.50003 4.11006C4.35003 4.54006 3.41003 5.90006 3.41003 7.12006V14.5501C3.41003 15.7301 4.19003 17.2801 5.14003 17.9901L9.44003 21.2001C10.85 22.2601 13.17 22.2601 14.58 21.2001L18.88 17.9901C19.83 17.2801 20.61 15.7301 20.61 14.5501V7.12006C20.61 5.89006 19.67 4.53006 18.52 4.10006L13.53 2.23006C12.68 1.92006 11.32 1.92006 10.49 2.23006Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.05005 11.8701L10.66 13.4801L14.96 9.18005" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="down" aria-hidden="true" focusable="false"><path fill-rule="evenodd" clip-rule="evenodd" d="M4.43057 8.51192C4.70014 8.19743 5.17361 8.161 5.48811 8.43057L12 14.0122L18.5119 8.43057C18.8264 8.16101 19.2999 8.19743 19.5695 8.51192C19.839 8.82642 19.8026 9.29989 19.4881 9.56946L12.4881 15.5695C12.2072 15.8102 11.7928 15.8102 11.5119 15.5695L4.51192 9.56946C4.19743 9.29989 4.161 8.82641 4.43057 8.51192Z" fill="currentColor"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="out" aria-hidden="true" focusable="false"><path fill-rule="evenodd" clip-rule="evenodd" d="M9 6.75C8.58579 6.75 8.25 6.41421 8.25 6C8.25 5.58579 8.58579 5.25 9 5.25H18C18.4142 5.25 18.75 5.58579 18.75 6V15C18.75 15.4142 18.4142 15.75 18 15.75C17.5858 15.75 17.25 15.4142 17.25 15V7.81066L6.53033 18.5303C6.23744 18.8232 5.76256 18.8232 5.46967 18.5303C5.17678 18.2374 5.17678 17.7626 5.46967 17.4697L16.1893 6.75H9Z" fill="currentColor"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="healthy" aria-hidden="true" focusable="false"><path d="M12 22C17.5 22 22 17.5 22 12C22 6.5 17.5 2 12 2C6.5 2 2 6.5 2 12C2 17.5 6.5 22 12 22Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.75 12L10.58 14.83L16.25 9.17004" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="error" aria-hidden="true" focusable="false"><path d="M12 9V14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.0001 21.41H5.94005C2.47005 21.41 1.02005 18.93 2.70005 15.9L5.82006 10.28L8.76006 5.00003C10.5401 1.79003 13.4601 1.79003 15.2401 5.00003L18.1801 10.29L21.3001 15.91C22.9801 18.94 21.5201 21.42 18.0601 21.42H12.0001V21.41Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.9945 17H12.0035" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="more" aria-hidden="true" focusable="false"><path d="M5 10C3.9 10 3 10.9 3 12C3 13.1 3.9 14 5 14C6.1 14 7 13.1 7 12C7 10.9 6.1 10 5 10Z" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.6"/><path d="M19 10C17.9 10 17 10.9 17 12C17 13.1 17.9 14 19 14C20.1 14 21 13.1 21 12C21 10.9 20.1 10 19 10Z" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.6"/><path d="M12 10C10.9 10 10 10.9 10 12C10 13.1 10.9 14 12 14C13.1 14 14 13.1 14 12C14 10.9 13.1 10 12 10Z" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.6"/></svg>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" class="reicon" data-icon="plugin" aria-hidden="true" focusable="false"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 1.25C11.3953 1.25 10.8384 1.40029 10.2288 1.65242C9.64008 1.89588 8.95633 2.25471 8.1049 2.70153L6.03739 3.78651C4.99242 4.33487 4.15616 4.77371 3.51047 5.20491C2.84154 5.65164 2.32632 6.12201 1.95112 6.75918C1.57718 7.39421 1.40896 8.08184 1.32829 8.90072C1.24999 9.69558 1.24999 10.6731 1.25 11.9026V12.0974C1.24999 13.3268 1.24999 14.3044 1.32829 15.0993C1.40896 15.9182 1.57718 16.6058 1.95112 17.2408C2.32632 17.878 2.84154 18.3484 3.51047 18.7951C4.15616 19.2263 4.99241 19.6651 6.03737 20.2135L8.10481 21.2984C8.95628 21.7453 9.64006 22.1041 10.2288 22.3476C10.8384 22.5997 11.3953 22.75 12 22.75C12.6047 22.75 13.1616 22.5997 13.7712 22.3476C14.3599 22.1041 15.0437 21.7453 15.8951 21.2985L17.9626 20.2135C19.0076 19.6651 19.8438 19.2263 20.4895 18.7951C21.1585 18.3484 21.6737 17.878 22.0489 17.2408C22.4228 16.6058 22.591 15.9182 22.6717 15.0993C22.75 14.3044 22.75 13.3269 22.75 12.0975V11.9025C22.75 10.6731 22.75 9.69557 22.6717 8.90072C22.591 8.08184 22.4228 7.39421 22.0489 6.75918C21.6737 6.12201 21.1585 5.65164 20.4895 5.20491C19.8438 4.77371 19.0076 4.33487 17.9626 3.7865L15.8951 2.70154C15.0437 2.25472 14.3599 1.89589 13.7712 1.65242C13.1616 1.40029 12.6047 1.25 12 1.25ZM8.7708 4.04608C9.66052 3.57917 10.284 3.2528 10.802 3.03856C11.3062 2.83004 11.6605 2.75 12 2.75C12.3395 2.75 12.6938 2.83004 13.198 3.03856C13.716 3.2528 14.3395 3.57917 15.2292 4.04608L17.2292 5.09563C18.3189 5.66748 19.0845 6.07032 19.6565 6.45232C19.9387 6.64078 20.1604 6.81578 20.3395 6.99174L17.0088 8.65708L8.50895 4.18349L8.7708 4.04608ZM6.94466 5.00439L6.7708 5.09563C5.68111 5.66747 4.91553 6.07032 4.34352 6.45232C4.06131 6.64078 3.83956 6.81578 3.66054 6.99174L12 11.1615L15.3572 9.48289L7.15069 5.16369C7.07096 5.12173 7.00191 5.06743 6.94466 5.00439ZM2.93768 8.30737C2.88718 8.52125 2.84901 8.76413 2.82106 9.04778C2.75084 9.7606 2.75 10.6644 2.75 11.9415V12.0585C2.75 13.3356 2.75084 14.2394 2.82106 14.9522C2.88974 15.6494 3.02022 16.1002 3.24367 16.4797C3.46587 16.857 3.78727 17.1762 4.34352 17.5477C4.91553 17.9297 5.68111 18.3325 6.7708 18.9044L8.7708 19.9539C9.66052 20.4208 10.284 20.7472 10.802 20.9614C10.9656 21.0291 11.1134 21.0832 11.25 21.1255V12.4635L2.93768 8.30737ZM12.75 21.1255C12.8866 21.0832 13.0344 21.0291 13.198 20.9614C13.716 20.7472 14.3395 20.4208 15.2292 19.9539L17.2292 18.9044C18.3189 18.3325 19.0845 17.9297 19.6565 17.5477C20.2127 17.1762 20.5341 16.857 20.7563 16.4797C20.9798 16.1002 21.1103 15.6494 21.1789 14.9522C21.2492 14.2394 21.25 13.3356 21.25 12.0585V11.9415C21.25 10.6644 21.2492 9.7606 21.1789 9.04778C21.151 8.76412 21.1128 8.52125 21.0623 8.30736L17.75 9.96352V13C17.75 13.4142 17.4142 13.75 17 13.75C16.5858 13.75 16.25 13.4142 16.25 13V10.7135L12.75 12.4635V21.1255Z" fill="currentColor"/></svg>
    </template>
</div>
`;
