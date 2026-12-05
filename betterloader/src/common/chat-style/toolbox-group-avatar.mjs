// Use an avatar that QQ already rendered at the viewport edge. Its profile
// click target stays in its own row, even when a virtual list recycles the tail.
export function trackGroupAvatar(list, confirmed) {
    let groups = [], carrier, tail, offset = 0, frame = 0, announced = false;
    const lifted = new Set();
    const resize = new ResizeObserver(schedule);
    const observed = new Set();
    const abort = new AbortController();
    function picture(avatar) {
        return avatar.matches('img,svg,.avatar') ? avatar : avatar.querySelector('img,.avatar,svg') || avatar;
    }

    function reset() {
        if (carrier) {
            carrier.removeAttribute('data-lt-floating');
            carrier.style.removeProperty('--lt-avatar-y');
            carrier.style.removeProperty('--lt-avatar-size');
        }
        tail?.removeAttribute('data-lt-muted-avatar');
        for (const node of lifted) {
            node.removeAttribute('data-lt-avatar-layer');
            node.style.removeProperty('--lt-avatar-contain');
        }
        lifted.clear(); carrier = tail = undefined; offset = 0;
    }

    function place(owner, end, size, top, lane) {
        if (owner.avatar !== carrier || tail !== end.avatar) {
            reset(); carrier = owner.avatar; tail = end.avatar;
            if (tail !== carrier) tail.setAttribute('data-lt-muted-avatar','');
            // Unclip only this avatar's branch, up to its single-message wrapper.
            // The scrollport continues to clip all messages and the floating avatar.
            const branch = [];
            for (let node = carrier.parentElement; node && node !== lane && node !== list; node = node.parentElement) {
                if (node.contains(owner.row) && node !== owner.row && node.childElementCount !== 1) break;
                const {contain,overflowX,overflowY,transform,position} = getComputedStyle(node);
                if (contain === 'none' && overflowX === 'visible' && overflowY === 'visible' && transform === 'none' && position === 'static') continue;
                const tokens = contain === 'strict' ? ['size','layout','style'] :
                    contain === 'content' ? ['layout','style'] : contain.split(' ').filter(token=>token!=='paint');
                branch.push([node,tokens.join(' ') || 'none']);
            }
            for (const [node,contain] of branch) {
                node.style.setProperty('--lt-avatar-contain',contain);
                node.setAttribute('data-lt-avatar-layer',''); lifted.add(node);
            }
            carrier.style.removeProperty('--lt-avatar-y');
            carrier.setAttribute('data-lt-floating','');
        }
        const height = size + 'px';
        if (carrier.style.getPropertyValue('--lt-avatar-size') !== height) carrier.style.setProperty('--lt-avatar-size',height);
        const baseTop = picture(carrier).getBoundingClientRect().top - offset;
        const next = Math.round((top - baseTop) * 100) / 100;
        if (Math.abs(next - offset) >= .01) {
            offset = next;
            carrier.style.setProperty('--lt-avatar-y', next + 'px');
        }
        if (!announced) { confirmed('sticky'); announced = true; }
    }

    function layout() {
        frame = 0;
        for (const {members, lane, clips} of groups) {
            const first = members[0], end = members[members.length - 1];
            if (!first.row.isConnected || !end.avatar?.isConnected) continue;
            let top = 0, bottom = document.documentElement.clientHeight;
            for (const clip of clips) {
                const y = clip.getBoundingClientRect().top + clip.clientTop;
                top = Math.max(top,y); bottom = Math.min(bottom,y + clip.clientHeight);
            }
            const start = first.row.getBoundingClientRect().top;
            if (bottom <= top || start >= bottom) continue;
            const last = picture(end.avatar).getBoundingClientRect();
            const restingBottom = last.bottom - (carrier === end.avatar ? offset : 0);
            if (!last.height || restingBottom <= top || restingBottom <= bottom - 6) continue;
            const y = Math.min(restingBottom - last.height, Math.max(start, bottom - 6 - last.height));
            if (y >= bottom || y + last.height <= top) continue;
            // Find the rendered row nearest the pinned picture. No element has
            // to paint from an off-screen or content-visibility-skipped row.
            let lo = 0, hi = members.length - 1;
            const center = y + last.height / 2;
            while (lo < hi) {
                const mid = (lo + hi) >>> 1;
                if (members[mid].row.getBoundingClientRect().bottom < center) lo = mid + 1;
                else hi = mid;
            }
            const owner = members[lo].avatar ? members[lo] : end;
            place(owner,end,last.height,y,lane);
            return;
        }
        if (carrier) reset();
    }
    function schedule() { if (!frame && (groups.length || carrier)) frame = requestAnimationFrame(layout); }

    document.addEventListener('scroll', event => {
        const target = event.target;
        if (target === document || (target instanceof Element && (target.contains(list) || list.contains(target)))) schedule();
    }, {capture:true,passive:true,signal:abort.signal});
    window.addEventListener('resize',schedule,{passive:true,signal:abort.signal});

    return {
        update(runs) {
            if (carrier && (!list.contains(carrier) || !list.contains(tail))) {
                reset();
                // Some virtualizers recycle a copy of a decorated row.
                for (const node of list.querySelectorAll('[data-lt-floating],[data-lt-muted-avatar],[data-lt-avatar-layer]')) {
                    node.removeAttribute('data-lt-floating'); node.removeAttribute('data-lt-muted-avatar');
                    node.removeAttribute('data-lt-avatar-layer');
                    for (const property of ['--lt-avatar-y','--lt-avatar-size','--lt-avatar-contain']) node.style.removeProperty(property);
                }
            }
            const clipsByLane = new Map(), sizes = new Set([list]);
            groups = runs.map(members => {
                const a = members[0].row, b = members[members.length-1].row;
                let lane = a.parentElement;
                while (lane && !lane.contains(b)) lane = lane.parentElement;
                let clips = clipsByLane.get(lane);
                if (!clips) {
                    clips = [];
                    for (let node = lane; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
                        if (/^(auto|scroll|overlay|hidden|clip)$/.test(getComputedStyle(node).overflowY)) {
                            clips.push(node); sizes.add(node);
                        }
                    }
                    clipsByLane.set(lane,clips);
                }
                for (const {row} of members) sizes.add(row);
                return {members,lane,clips};
            });
            for (const node of observed) if (!sizes.has(node)) { resize.unobserve(node); observed.delete(node); }
            for (const node of sizes) if (!observed.has(node)) { resize.observe(node); observed.add(node); }
            schedule();
        },
        dispose() {
            abort.abort(); resize.disconnect(); cancelAnimationFrame(frame); reset();
        }
    };
}
