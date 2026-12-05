import { Runtime } from './runtime.js';
const watched = new WeakSet();
const elements = new WeakMap();
function record(component) {
    let element = component.vnode?.el;
    while (element && !(element instanceof HTMLElement)) element = element.parentElement;
    if (!element) return;
    element.__VUE__ ||= []; if (!element.__VUE__.includes(component)) element.__VUE__.push(component);
    element.classList.add('vue-component'); elements.set(component, element);
    Runtime.triggerHooks('onVueComponentMount', [component]);
}
function watch(component) {
    if (watched.has(component)) return; watched.add(component);
    const descriptor = Object.getOwnPropertyDescriptor(component, 'isUnmounted');
    if (!descriptor || descriptor.configurable) {
        let unmounted = component.isUnmounted;
        Object.defineProperty(component, 'isUnmounted', { configurable: true, enumerable: descriptor?.enumerable ?? true, get: () => unmounted, set(value) {
            unmounted = value; if (!value) return;
            Runtime.triggerHooks('onVueComponentUnmount', [component]);
            const element = elements.get(component);
            if (element) { element.__VUE__ = element.__VUE__.filter(item => item !== component); if (!element.__VUE__.length) { delete element.__VUE__; element.classList.remove('vue-component'); } elements.delete(component); }
        } });
    }
    if (component.vnode.el) { record(component); return; }
    const elDescriptor = Object.getOwnPropertyDescriptor(component.vnode, 'el');
    if (elDescriptor && !elDescriptor.configurable) return;
    let value = component.vnode.el; let mounted = false;
    Object.defineProperty(component.vnode, 'el', { configurable: true, enumerable: elDescriptor?.enumerable ?? true, get: () => value, set(next) { value = next; if (!mounted && value) { mounted = true; record(component); } } });
}
export function installHook() {
    const NativeProxy = globalThis.Proxy;
    const wrapped = new NativeProxy(NativeProxy, { construct(target, args, newTarget) {
        const result = Reflect.construct(target, args, newTarget); const component = args[0]?._;
        if (component?.uid >= 0 && component.vnode) { try { watch(component); } catch (error) { console.error('[BetterLoader:Vue]', error.message); } }
        return result;
    } });
    globalThis.Proxy = wrapped;
    window.addEventListener('unload', () => { if (globalThis.Proxy === wrapped) globalThis.Proxy = NativeProxy; }, { once: true });
}
