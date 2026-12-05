// In-process subset of Chronocat's engine lifecycle and named method registry.
const methods = new Map();
const owners = new Map();
const api = Object.create(null);
api.has = name => methods.has(name);
async function load(engine) {
    if (typeof engine?.name !== 'string' || !engine.name.trim() || typeof engine.apply !== 'function') {
        throw new Error('引擎需要名称和 apply 函数');
    }
    if (owners.has(engine.name)) throw new Error('引擎已经加载：' + engine.name);
    const staged = new Map();
    const contextApi = Object.create(api);
    let accepting = true;
    contextApi.register = (owner, defaultPriority = 0) => {
        if (owner !== engine.name) throw new Error('引擎注册名不匹配');
        return (name, implementation, priority = defaultPriority) => {
            if (!accepting || !/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/i.test(name) ||
                typeof implementation !== 'function' || !Number.isFinite(priority)) throw new Error('引擎方法无效');
            staged.set(name, {implementation,priority:priority === -1 ? defaultPriority : priority});
        };
    };
    owners.set(engine.name, engine.version);
    try {
        const loaded = engine.apply({chronocat:{api:contextApi, whenReady:() => Promise.resolve()}});
        if (loaded && typeof loaded.then === 'function') await loaded;
        for (const [name, value] of staged) {
            if (methods.has(name) && methods.get(name).priority > value.priority) continue;
            methods.set(name,value);
            api[name] = value.implementation;
        }
    } catch (error) { owners.delete(engine.name); throw error; }
    finally { accepting = false; }
}
module.exports = { api, load };
