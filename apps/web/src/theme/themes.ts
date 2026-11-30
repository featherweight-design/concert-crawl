import { firstReadableInk } from './contrast';

export type ThemeName =
  | 'electric'
  | 'jade'
  | 'light'
  | 'pulse'
  | 'forge'
  | 'bluenote'
  | 'drip'
  | 'cedar'
  | 'gloss';

export interface ThemeMeta {
  label: string;
  mode: 'dark' | 'light';
  role: string;
}

export const THEME_META: Record<ThemeName, ThemeMeta> = {
  electric: { label: 'Electric', mode: 'dark', role: 'base' },
  jade: { label: 'Jade', mode: 'dark', role: 'base' },
  light: { label: 'Light', mode: 'light', role: 'base' },
  pulse: { label: 'Pulse', mode: 'dark', role: 'EDM' },
  forge: { label: 'Forge', mode: 'dark', role: 'Metal' },
  bluenote: { label: 'Blue Note', mode: 'dark', role: 'Jazz' },
  drip: { label: 'Drip', mode: 'dark', role: 'Hip-hop' },
  cedar: { label: 'Cedar', mode: 'dark', role: 'Indie / Folk' },
  gloss: { label: 'Gloss', mode: 'dark', role: 'Pop' },
};

const electric: Record<string, string> = {
  bg: '#070A1A',
  'bg-elevated': '#0E1226',
  'surface-1': '#11162E',
  'surface-2': '#171D3A',
  'surface-3': '#1F2748',
  fg: '#E8F3FF',
  'fg-muted': '#9AA8C7',
  'fg-subtle': '#5A6788',
  'fg-on-accent': '#070A1A',
  border: '#1F2748',
  'border-strong': '#2C3661',
  'border-focus': '#7AE6FF',
  signal: '#7AE6FF',
  'signal-muted': '#3FA3C2',
  accent: '#FF7BD4',
  'accent-2': '#FF7BD4',
  'accent-muted': '#B8559A',
  success: '#7BFFB0',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#7AE6FF',
  'overlay-hover': 'rgba(122,230,255,0.08)',
  'overlay-press': 'rgba(122,230,255,0.16)',
  scrim: 'rgba(7,10,26,0.72)',
  'image-tint': 'rgba(7,10,26,0.20)',
  'shadow-soft': 'rgba(7,10,26,0.45)',
  'shadow-strong': 'rgba(7,10,26,0.62)',
  'glow-1': 'rgba(188,119,242,0.15)',
  'glow-2': 'rgba(122,230,255,0.09)',
};

const jade: Record<string, string> = {
  bg: '#06201F',
  'bg-elevated': '#0A2A28',
  'surface-1': '#0E3331',
  'surface-2': '#143E3B',
  'surface-3': '#1A4A47',
  fg: '#E6FFF6',
  'fg-muted': '#8FBFB0',
  'fg-subtle': '#557A6F',
  'fg-on-accent': '#06201F',
  border: '#1A4A47',
  'border-strong': '#2A5C57',
  'border-focus': '#1FFFC2',
  signal: '#1FFFC2',
  'signal-muted': '#15B58A',
  accent: '#9B5CFF',
  'accent-2': '#9B5CFF',
  'accent-muted': '#6F44B5',
  success: '#1FFFC2',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#1FFFC2',
  'overlay-hover': 'rgba(31,255,194,0.08)',
  'overlay-press': 'rgba(31,255,194,0.16)',
  scrim: 'rgba(6,32,31,0.72)',
  'image-tint': 'rgba(6,32,31,0.20)',
  'shadow-soft': 'rgba(6,32,31,0.45)',
  'shadow-strong': 'rgba(6,32,31,0.62)',
  'glow-1': 'rgba(155,92,255,0.14)',
  'glow-2': 'rgba(31,255,194,0.07)',
};

const light: Record<string, string> = {
  bg: '#FAFCFF',
  'bg-elevated': '#FFFFFF',
  'surface-1': '#F2F5FB',
  'surface-2': '#E8EDF6',
  'surface-3': '#DCE3F0',
  fg: '#070A1A',
  'fg-muted': '#4A5374',
  'fg-subtle': '#8A93B0',
  'fg-on-accent': '#FFFFFF',
  border: '#DCE3F0',
  'border-strong': '#B8C2D6',
  'border-focus': '#0080A0',
  signal: '#0080A0',
  'signal-muted': '#4DABC2',
  accent: '#E0297A',
  'accent-2': '#E0297A',
  'accent-muted': '#B0205F',
  success: '#1F8A4F',
  warning: '#B86E00',
  danger: '#C42940',
  focus: '#0080A0',
  // Trust tones (addendum 6 item 38): all three were under 4.5:1 at 9.5px on
  // Light's ground, so each is darkened, same hue. `--signal`, `--warning` and
  // `--danger` keep their values everywhere else.
  'trust-community': '#006A85',
  'trust-boxoffice': '#8F5500',
  'trust-resale': '#B3243A',
  'overlay-hover': 'rgba(7,10,26,0.04)',
  'overlay-press': 'rgba(7,10,26,0.08)',
  scrim: 'rgba(7,10,26,0.40)',
  'image-tint': 'transparent',
  'shadow-soft': 'rgba(7,10,26,0.12)',
  'shadow-strong': 'rgba(7,10,26,0.20)',
  'glow-1': 'rgba(224,41,122,0.07)',
  'glow-2': 'rgba(0,128,160,0.05)',
};

const pulse: Record<string, string> = {
  bg: '#050008',
  'bg-elevated': '#0C0314',
  'surface-1': '#11041B',
  'surface-2': '#1A0828',
  'surface-3': '#240E38',
  fg: '#F4ECFF',
  'fg-muted': '#A38FBF',
  'fg-subtle': '#5F4D7A',
  'fg-on-accent': '#050008',
  border: '#250F38',
  'border-strong': '#3D1A58',
  'border-focus': '#C8FF2E',
  signal: '#C8FF2E',
  'signal-muted': '#8AB520',
  accent: '#FF2EC8',
  'accent-2': '#FF2EC8',
  'accent-muted': '#B820A0',
  success: '#7BFFB0',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#C8FF2E',
  'overlay-hover': 'rgba(200,255,46,0.08)',
  'overlay-press': 'rgba(200,255,46,0.16)',
  scrim: 'rgba(5,0,8,0.72)',
  'image-tint': 'rgba(5,0,8,0.20)',
  'shadow-soft': 'rgba(5,0,8,0.45)',
  'shadow-strong': 'rgba(5,0,8,0.62)',
  'glow-1': 'rgba(255,46,200,0.15)',
  'glow-2': 'rgba(200,255,46,0.06)',
};

const forge: Record<string, string> = {
  bg: '#060403',
  'bg-elevated': '#100C0A',
  'surface-1': '#171210',
  'surface-2': '#211915',
  'surface-3': '#2D2820',
  fg: '#ECDCC4',
  'fg-muted': '#9A8775',
  'fg-subtle': '#5C5042',
  'fg-on-accent': '#060403',
  border: '#26201A',
  'border-strong': '#3D3128',
  'border-focus': '#C8211A',
  signal: '#C8211A',
  'signal-muted': '#8A1712',
  accent: '#ECDCC4',
  'accent-2': '#ECDCC4',
  'accent-muted': '#9A8870',
  success: '#7BFFB0',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#C8211A',
  // Community was a red beside Resale, and 3.1:1 (item 38).
  'trust-community': '#8FB3D9',
  'overlay-hover': 'rgba(200,33,26,0.08)',
  'overlay-press': 'rgba(200,33,26,0.16)',
  scrim: 'rgba(6,4,3,0.72)',
  'image-tint': 'rgba(6,4,3,0.20)',
  'shadow-soft': 'rgba(6,4,3,0.45)',
  'shadow-strong': 'rgba(6,4,3,0.62)',
  'glow-1': 'rgba(200,33,26,0.16)',
  'glow-2': 'rgba(236,220,196,0.05)',
};

const bluenote: Record<string, string> = {
  bg: '#0E0A1F',
  'bg-elevated': '#150F2A',
  'surface-1': '#1C1538',
  'surface-2': '#251D48',
  'surface-3': '#2E2558',
  fg: '#EFE6F5',
  'fg-muted': '#A498BD',
  'fg-subtle': '#685E82',
  'fg-on-accent': '#0E0A1F',
  border: '#33285E',
  'border-strong': '#4A3A82',
  'border-focus': '#4DA3FF',
  signal: '#4DA3FF',
  'signal-muted': '#2E72C0',
  accent: '#E83A6E',
  'accent-2': '#E83A6E',
  'accent-muted': '#A02855',
  success: '#7BFFB0',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#4DA3FF',
  'overlay-hover': 'rgba(77,163,255,0.08)',
  'overlay-press': 'rgba(77,163,255,0.16)',
  scrim: 'rgba(14,10,31,0.72)',
  'image-tint': 'rgba(14,10,31,0.20)',
  'shadow-soft': 'rgba(14,10,31,0.45)',
  'shadow-strong': 'rgba(14,10,31,0.62)',
  'glow-1': 'rgba(232,58,110,0.12)',
  'glow-2': 'rgba(77,163,255,0.1)',
};

const drip: Record<string, string> = {
  bg: '#000000',
  'bg-elevated': '#0A0A0A',
  'surface-1': '#111111',
  'surface-2': '#181818',
  'surface-3': '#242424',
  fg: '#F5F5F5',
  'fg-muted': '#8A8A8A',
  'fg-subtle': '#4D4D4D',
  'fg-on-accent': '#000000',
  border: '#1F1F1F',
  'border-strong': '#383838',
  'border-focus': '#2EFF6B',
  signal: '#2EFF6B',
  'signal-muted': '#1DB050',
  accent: '#FF7A1A',
  'accent-2': '#FF2EC8',
  'accent-muted': '#B85A10',
  success: '#2EFF6B',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#2EFF6B',
  'overlay-hover': 'rgba(46,255,107,0.08)',
  'overlay-press': 'rgba(46,255,107,0.16)',
  scrim: 'rgba(0,0,0,0.72)',
  'image-tint': 'rgba(0,0,0,0.20)',
  'shadow-soft': 'rgba(0,0,0,0.45)',
  'shadow-strong': 'rgba(0,0,0,0.62)',
  'glow-1': 'rgba(255,122,26,0.12)',
  'glow-2': 'rgba(46,255,107,0.06)',
};

const cedar: Record<string, string> = {
  bg: '#10201A',
  'bg-elevated': '#162A22',
  'surface-1': '#1B342B',
  'surface-2': '#234035',
  'surface-3': '#2C4E3E',
  fg: '#EFEAE0',
  'fg-muted': '#A8B0A0',
  'fg-subtle': '#6B7368',
  'fg-on-accent': '#10201A',
  border: '#2D4D40',
  'border-strong': '#3F6256',
  'border-focus': '#D89A8A',
  signal: '#D89A8A',
  'signal-muted': '#9A6860',
  accent: '#C8A04A',
  'accent-2': '#C8A04A',
  'accent-muted': '#8A7030',
  success: '#7BFFB0',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#D89A8A',
  // Community was a dusty red beside Resale (item 38).
  'trust-community': '#8CC7E8',
  'overlay-hover': 'rgba(216,154,138,0.08)',
  'overlay-press': 'rgba(216,154,138,0.16)',
  scrim: 'rgba(16,32,26,0.72)',
  'image-tint': 'rgba(16,32,26,0.20)',
  'shadow-soft': 'rgba(16,32,26,0.45)',
  'shadow-strong': 'rgba(16,32,26,0.62)',
  'glow-1': 'rgba(200,160,74,0.12)',
  'glow-2': 'rgba(216,154,138,0.08)',
};

const gloss: Record<string, string> = {
  bg: '#0F0810',
  'bg-elevated': '#170F1A',
  'surface-1': '#1E1521',
  'surface-2': '#28192F',
  'surface-3': '#34243C',
  fg: '#F8EFF5',
  'fg-muted': '#B89DC0',
  'fg-subtle': '#6E5577',
  'fg-on-accent': '#0F0810',
  border: '#2B1F33',
  'border-strong': '#4A3358',
  'border-focus': '#FF5BA1',
  signal: '#FF5BA1',
  'signal-muted': '#C03878',
  accent: '#C8D4E0',
  'accent-2': '#C8D4E0',
  'accent-muted': '#8A95A0',
  success: '#7BFFB0',
  warning: '#FFD27A',
  danger: '#FF7A8A',
  focus: '#FF5BA1',
  // Community was a pink beside Resale (item 38).
  'trust-community': '#A9B4FF',
  'overlay-hover': 'rgba(255,91,161,0.08)',
  'overlay-press': 'rgba(255,91,161,0.16)',
  scrim: 'rgba(15,8,16,0.72)',
  'image-tint': 'rgba(15,8,16,0.20)',
  'shadow-soft': 'rgba(15,8,16,0.45)',
  'shadow-strong': 'rgba(15,8,16,0.62)',
  'glow-1': 'rgba(255,91,161,0.14)',
  'glow-2': 'rgba(200,212,224,0.06)',
};

/**
 * Tokens derived from a palette by contrast rather than hand-listed.
 *
 * `toast-action`: the action in a toast on `--surface-3` (B+ addendum 3,
 * board 04/removed-d draws it in `--signal`). It keeps `--signal` wherever
 * that reaches AA on `--surface-3` and falls back to `--fg` where it does not
 * (Light's #0080A0 and Forge's #C8211A both fall short).
 *
 * `trust-community`, `trust-boxoffice`, `trust-resale` (item 38): the trust
 * pill tones. A palette that does not name one gets `--signal`, `--warning`
 * and `--danger`, so five themes do not change.
 */
const withDerived = (
  palette: Record<string, string>,
): Record<string, string> => ({
  ...palette,
  'trust-community': palette['trust-community'] ?? palette.signal ?? '',
  'trust-boxoffice': palette['trust-boxoffice'] ?? palette.warning ?? '',
  'trust-resale': palette['trust-resale'] ?? palette.danger ?? '',
  'toast-action': firstReadableInk(palette['surface-3'] ?? '', [
    palette.signal ?? '',
    palette.fg ?? '',
  ]),
});

export const THEMES: Record<ThemeName, Record<string, string>> = {
  electric: withDerived(electric),
  jade: withDerived(jade),
  light: withDerived(light),
  pulse: withDerived(pulse),
  forge: withDerived(forge),
  bluenote: withDerived(bluenote),
  drip: withDerived(drip),
  cedar: withDerived(cedar),
  gloss: withDerived(gloss),
};

export const THEME_NAMES = [
  'electric',
  'jade',
  'light',
  'pulse',
  'forge',
  'bluenote',
  'drip',
  'cedar',
  'gloss',
] as const satisfies readonly ThemeName[];
