const environmentKey = Symbol.for('BetterLoader.preload.environment');
const environment = globalThis[environmentKey];
delete globalThis[environmentKey];
class File {
    static cache = new Map();
    static request(file, method) {
        const key = `${method}:${file}`;
        if (File.cache.has(key)) return File.cache.get(key);
        const xhr = new XMLHttpRequest();
        const encoded = file.split('/').map(encodeURIComponent).join('/');
        xhr.open(method, 'local://' + (file.startsWith('/') ? '' : '/') + encoded, false); xhr.send();
        if (xhr.status !== 200 && xhr.status !== 404) throw new Error(`无法读取预加载模块：${file} (${xhr.status})`);
        const result = { exists: xhr.status === 200, text: xhr.responseText }; File.cache.set(key, result); return result;
    }
    static read(file) { const result = File.request(file, 'GET'); if (!result.exists) throw new Error(`模块不存在：${file}`); return result.text; }
    static exists(file) { return File.request(file, 'HEAD').exists; }
}
class Path {
    static isWindows(file) { return /^[a-zA-Z]:/.test(file); }
    static isAbsolute(file) { return Path.isWindows(file) || file.startsWith('/'); }
    static normalize(file) {
        if (environment.os.platform === 'win32') file = file.replaceAll('\\', '/');
        const drive = Path.isWindows(file) ? file.slice(0, 2) + '/' : file.startsWith('/') ? '/' : '';
        const parts = [];
        for (const part of file.slice(drive.length).split('/')) { if (!part || part === '.') continue; if (part === '..') parts.pop(); else parts.push(part); }
        return drive + parts.join('/');
    }
    static dirname(file) { return file.slice(0, file.lastIndexOf('/')) || '/'; }
}
class Module {
    static cache = new Map();
    constructor(file) { this.id = file; this.exports = {}; }
    static require(id, parent) {
        if (!id.startsWith('.') && !Path.isAbsolute(id)) {
            try { return require(id); }
            catch (error) { if (error.code !== 'MODULE_NOT_FOUND' && !/module not found|Cannot find module/i.test(error.message)) throw error; }
        }
        const base = Path.normalize(Path.isAbsolute(id) ? id : `${Path.dirname(parent)}/${id}`);
        let file;
        for (const suffix of ['', '.js', '.json', '/index.js']) if (File.exists(base + suffix)) { file = base + suffix; break; }
        if (!file) throw new Error(`Module not found: ${id} (from ${parent})`);
        if (Module.cache.has(file)) return Module.cache.get(file).exports;
        const current = new Module(file); Module.cache.set(file, current);
        try {
            if (file.endsWith('.json')) current.exports = JSON.parse(File.read(file));
            else if (file.endsWith('.js')) {
                const context = { module: current, exports: current.exports, require: id => Module.require(id, file), global, process, Buffer, setImmediate, clearImmediate, __filename: file, __dirname: Path.dirname(file), LiteLoader: environment };
                new Function(...Object.keys(context), File.read(file))(...Object.values(context));
            } else throw new Error(`不支持的模块扩展名：${file}`);
            return current.exports;
        } catch (error) { Module.cache.delete(file); throw error; }
    }
}
if (environment) Module.require(Path.normalize(`${environment.path.root}/src/preload.js`), '/');
