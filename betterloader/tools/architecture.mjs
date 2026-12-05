import fs from 'node:fs';
import path from 'node:path';
import { isBuiltin, createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'acorn';
import ts from 'typescript';

const roots = ['src', 'plugins', 'examples', 'website', 'tools'];
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const sdkPrefix = 'local://root/';
const script = /\.(?:[cm]?js|tsx?)$/;

function* sourceFiles(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) yield* sourceFiles(file);
        if (entry.isFile() && script.test(entry.name) && !entry.name.endsWith('.d.ts')) yield file;
    }
}

// Read TypeScript syntax directly to keep diagnostics on their original lines.
function moduleReferences(source, file) {
    if (!/\.tsx?$/.test(file)) {
        const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true });
        return Array.from(references(ast), ref => ({
            name: ref.type === 'Literal' ? ref.value :
                ref.type === 'TemplateLiteral' && !ref.expressions.length ? ref.quasis[0].value.cooked : undefined,
            line: ref.loc.start.line
        }));
    }
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const refs = [];
    function visit(node) {
        let ref;
        if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) ref = node.moduleSpecifier;
        if (ts.isExportDeclaration(node) && !node.isTypeOnly) ref = node.moduleSpecifier;
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) ref = node.arguments[0];
        if (ref) refs.push({ name: ts.isStringLiteralLike(ref) ? ref.text : undefined, line: ast.getLineAndCharacterOfPosition(ref.getStart(ast)).line + 1 });
        ts.forEachChild(node, visit);
    }
    visit(ast);
    return refs;
}

function owner(file) {
    const [area, name] = file.split('/');
    if (file === 'website/check-browser.mjs') return 'website-qa';
    if (file === 'tools/check-market-installs.cjs') return 'market-qa';
    if (file === 'website/build.mjs') return 'website-build';
    if (area === 'src') return name.replace(/\.js$/, '');
    if (area === 'plugins' || area === 'examples') return area + '/' + name;
    return area;
}

const imports = {
    core: [], common: [], adapters: ['core'],
    main: ['adapters', 'core', 'common'], preload: ['common'], renderer: ['common'],
    tools: ['core'], website: [], 'website-qa': ['website', 'tools'], 'website-build': ['website', 'tools'],
    'market-qa': ['main', 'tools']
};

function* references(node) {
    switch (node.type) {
        case 'ImportDeclaration':
        case 'ExportAllDeclaration':
        case 'ExportNamedDeclaration':
            if (node.source) yield node.source;
            break;
        case 'ImportExpression':
            yield node.source;
            break;
        case 'CallExpression':
            if (node.callee.type === 'Identifier' && node.callee.name === 'require' && node.arguments.length) {
                yield node.arguments[0];
            }
            break;
    }
    for (const value of Object.values(node)) {
        if (Array.isArray(value)) {
            for (const item of value) if (item?.type) yield* references(item);
        } else if (value?.type) yield* references(value);
    }
}

export function analyze(root = packageRoot) {
    root = fs.realpathSync(root);
    const { dependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const graph = new Map();
    const errors = [];
    const relative = file => path.relative(root, file).split(path.sep).join('/');
    for (const dir of roots) {
        const folder = path.join(root, dir);
        for (const absolute of sourceFiles(folder)) {
            const file = relative(absolute);
            const from = owner(file);
            if (!Object.hasOwn(imports, from) && !/^(plugins|examples)\//.test(from)) errors.push(file + ' 缺少模块边界定义');
            const edges = new Set();
            graph.set(file, edges);
            const source = fs.readFileSync(path.join(root, file), 'utf8');
            for (const { name: specifier, line } of moduleReferences(source, file)) {
                const location = file + ':' + line;
                if (typeof specifier !== 'string') {
                    if (from === 'core' || from === 'common') errors.push(location + ' 核心依赖必须可静态解析');
                    continue;
                }
                const websiteAlias = file.startsWith('website/') && specifier.startsWith('@/');
                if (!websiteAlias && !specifier.startsWith('.') && !specifier.startsWith(sdkPrefix)) {
                    if (file.startsWith('src/')) {
                        const electron = /^electron(?:\/|$)/.test(specifier);
                        const parts = specifier.split('/');
                        const pkg = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
                        if (from === 'common' || from === 'renderer') errors.push(location + ' 浏览器代码无法解析裸模块 ' + specifier);
                        else if (from === 'core' && electron) errors.push(location + ' core 引用 Electron');
                        else if (!isBuiltin(specifier) && !electron && !Object.hasOwn(dependencies, pkg)) {
                            errors.push(location + ' 核心发行包未声明依赖 ' + pkg);
                        }
                    }
                    continue;
                }
                const spec = websiteAlias ? path.join(root, 'website', specifier.slice(2)) :
                    specifier.startsWith(sdkPrefix) ? path.join(root, specifier.slice(sdkPrefix.length)) : specifier;
                let resolved;
                try {
                    resolved = /\.tsx?$/.test(file)
                        ? ts.resolveModuleName(spec, absolute, { moduleResolution: ts.ModuleResolutionKind.Bundler }, ts.sys).resolvedModule?.resolvedFileName
                        : createRequire(absolute).resolve(spec);
                    if (!resolved) throw new Error('Missing module');
                }
                catch { errors.push(location + ' 无法解析 ' + specifier); continue; }
                const target = relative(resolved);
                edges.add(target);
                if (['manifest.schema.json', 'package.json'].includes(target) && ['main', 'core', 'tools'].includes(from)) continue;
                const to = owner(target);
                const pluginSDK = /^(plugins|examples)\//.test(from) && target === 'src/renderer/plugin-ui.js';
                if (from !== to && !imports[from]?.includes(to) && !pluginSDK) errors.push(location + ' 跨层依赖 ' + target);
            }
        }
    }
    const visited = new Set(), visiting = new Set();
    function visit(file, stack) {
        if (visiting.has(file)) {
            errors.push('循环依赖 ' + [...stack.slice(stack.indexOf(file)), file].join(' → '));
            return;
        }
        if (visited.has(file)) return;
        visited.add(file);
        visiting.add(file);
        stack.push(file);
        for (const next of graph.get(file) || []) visit(next, stack);
        stack.pop();
        visiting.delete(file);
    }
    for (const file of graph.keys()) visit(file, []);
    return { graph, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { graph, errors } = analyze();
    if (process.argv.includes('--dot')) {
        console.log('digraph BetterLoader {');
        for (const [file, edges] of graph) {
            console.log('  ' + JSON.stringify(file) + ';');
            for (const target of edges) console.log('  ' + JSON.stringify(file) + ' -> ' + JSON.stringify(target) + ';');
        }
        console.log('}');
    } else console.log(graph.size + ' 个 JavaScript 模块，' + errors.length + ' 项依赖违规');
    for (const error of errors) console.error(error);
    if (errors.length) process.exitCode = 1;
}
