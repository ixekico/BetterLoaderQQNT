const base = {
    paper: '#FFFCF0', 50: '#F2F0E5', 100: '#E6E4D9', 150: '#DAD8CE', 200: '#CECDC3',
    300: '#B7B5AC', 400: '#9F9D96', 500: '#878580', 600: '#6F6E69', 700: '#575653',
    800: '#403E3C', 850: '#343331', 900: '#282726', 950: '#1C1B1A', black: '#100F0F'
};

export const palettes = {
    light: { bg: base.paper, surface: base[50], ui: base[100], ui2: base[150], ui3: base[200],
        tx: base.black, tx2: base[600], tx3: base[300], focus: base[600] },
    dark: { bg: base.black, surface: base[950], ui: base[900], ui2: base[850], ui3: base[800],
        tx: base[200], tx2: base[500], tx3: base[700], focus: base[400] }
};

function declarations(scheme) {
    const tokens = Object.entries(palettes[scheme]).map(([key, value]) => `--fx-${key}:${value};`).join('');
    return `color-scheme:only ${scheme};${tokens}`;
}
const dark = declarations('dark');
export const paletteCSS = `:root{${declarations('light')}}:root.dark{${dark}}@media(prefers-color-scheme:dark){:root:not(.light){${dark}}}`;
