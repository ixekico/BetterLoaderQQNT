import { useSyncExternalStore } from 'react';
import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AppearanceMode } from './appearance';

const modes = [
    { value: 'system', label: '跟随系统', icon: MonitorIcon },
    { value: 'light', label: '浅色模式', icon: SunIcon },
    { value: 'dark', label: '深色模式', icon: MoonIcon }
] as const;

export function AppearanceMenu() {
    const store = window.betterLoaderAppearance;
    const mode = useSyncExternalStore(store.subscribe, store.get);
    const choice = modes.find(item => item.value === mode)!;
    return <Select<AppearanceMode> items={modes} value={mode} onValueChange={value => { if (value) store.set(value); }}>
        <SelectTrigger aria-label="外观" title={'外观 · ' + choice.label} className="appearance-picker min-h-11">
            <choice.icon aria-hidden /><SelectValue className="hidden lg:inline" />
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false}><SelectGroup>
            {modes.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
        </SelectGroup></SelectContent>
    </Select>;
}
