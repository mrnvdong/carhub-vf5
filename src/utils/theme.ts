import { MapTheme } from '../types';

export function isLightMapTheme(theme: MapTheme): boolean {
  return theme === 'vector3d' || theme === 'osm';
}

export interface CarThemeTokens {
  isLight: boolean;
  shell: string;
  rail: string;
  railNavIdle: string;
  railNavActive: string;
  railCockpitActive: string;
  railTvActive: string;
  railFootballActive: string;
  railNewsActive: string;
  railMovieActive: string;
  railToolBtn: string;
  card: string;
  cardElevated: string;
  well: string;
  text: string;
  textSub: string;
  textMuted: string;
  textDim: string;
  divider: string;
  iconBtn: string;
  chipIdle: string;
  chipActive: string;
  segTrack: string;
  segActive: string;
  segIdle: string;
  input: string;
  primaryCta: string;
  primaryCtaIcon: string;
  itemIdle: string;
  itemActive: string;
  modalBackdrop: string;
  miniPlayer: string;
  toast: string;
  scrubber: string;
}

const LIGHT_THEME: CarThemeTokens = {
  isLight: true,
  shell: 'bg-[#e8edf5] text-slate-950',
  rail: 'bg-white border-slate-300 shadow-sm',
  railNavIdle: 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/75',
  railNavActive: 'bg-slate-900 text-white border border-slate-900 shadow-sm',
  railCockpitActive: 'bg-emerald-600 text-white border border-emerald-600 shadow-sm',
  railTvActive: 'bg-blue-600 text-white border border-blue-600 shadow-sm',
  railFootballActive: 'bg-green-700 text-white border border-green-700 shadow-sm',
  railNewsActive: 'bg-amber-600 text-white border border-amber-600 shadow-sm',
  railMovieActive: 'bg-violet-600 text-white border border-violet-600 shadow-sm',
  railToolBtn: 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700',
  card: 'bg-white border-slate-300 shadow-[0_8px_24px_rgba(15,23,42,0.09)]',
  cardElevated:
    'bg-white border-slate-300 shadow-[0_10px_28px_rgba(15,23,42,0.13)]',
  well: 'bg-slate-100 border-slate-300',
  text: 'text-slate-950',
  textSub: 'text-slate-700',
  textMuted: 'text-slate-600',
  textDim: 'text-slate-500',
  divider: 'border-slate-200',
  iconBtn:
    'bg-slate-100 hover:bg-slate-200 border-slate-300/90 text-slate-700 hover:text-slate-950',
  chipIdle: 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100',
  chipActive: 'bg-slate-900 text-white border-slate-900 shadow',
  segTrack: 'bg-slate-200/95 border-slate-300/90',
  segActive: 'bg-white text-slate-950 shadow-sm',
  segIdle: 'text-slate-600 hover:text-slate-950',
  input:
    'bg-white border-slate-300 text-slate-950 placeholder-slate-400 focus:border-blue-600 focus:bg-white',
  primaryCta:
    'bg-slate-950 hover:bg-slate-800 text-white shadow-[0_6px_18px_rgba(15,23,42,0.25)]',
  primaryCtaIcon: 'fill-white text-white',
  itemIdle: 'bg-white hover:bg-slate-100 border-slate-300',
  itemActive: 'bg-blue-50 border-blue-600 shadow-sm',
  modalBackdrop: 'bg-[#eef2f7] text-slate-950',
  miniPlayer:
    'bg-white hover:bg-slate-50 border-slate-300 shadow-[0_8px_24px_rgba(15,23,42,0.14)]',
  toast: 'bg-slate-900 text-white border-slate-700',
  scrubber: 'car-scrubber car-scrubber-light',
};

const DARK_THEME: CarThemeTokens = {
  isLight: false,
  shell: 'bg-[#070a12] text-slate-100',
  rail: 'bg-[#0c1322] border-white/15',
  railNavIdle: 'text-white/70 hover:text-white hover:bg-white/10',
  railNavActive: 'bg-white/20 text-white border border-white/25 shadow-inner',
  railCockpitActive:
    'bg-emerald-500/25 text-emerald-200 border border-emerald-400/45 shadow-inner',
  railTvActive: 'bg-sky-500/25 text-sky-200 border border-sky-400/50 shadow-inner',
  railFootballActive:
    'bg-green-500/25 text-green-200 border border-green-400/50 shadow-inner',
  railNewsActive: 'bg-amber-500/25 text-amber-200 border border-amber-400/50 shadow-inner',
  railMovieActive: 'bg-violet-500/25 text-violet-200 border border-violet-400/50 shadow-inner',
  railToolBtn: 'bg-[#162033] hover:bg-[#1e2b44] border-white/15 text-white/85',
  card: 'bg-[#0f172a]/[0.96] border-white/15 shadow-xl',
  cardElevated: 'bg-[#111b2e] border-white/18 shadow-2xl',
  well: 'bg-[#080d18] border-white/12',
  text: 'text-white',
  textSub: 'text-slate-300',
  textMuted: 'text-slate-400',
  textDim: 'text-slate-500',
  divider: 'border-white/12',
  iconBtn: 'bg-[#172236] hover:bg-[#202f4a] border-white/15 text-white/90 hover:text-white',
  chipIdle: 'bg-[#162033] text-white/90 border-white/15 hover:bg-[#202e48]',
  chipActive: 'bg-white text-black border-white shadow',
  segTrack: 'bg-[#070b14] border-white/15',
  segActive: 'bg-white text-slate-950 shadow-sm',
  segIdle: 'text-slate-300 hover:text-white',
  input: 'bg-[#090e1a] border-white/18 text-white placeholder-slate-400 focus:border-sky-400',
  primaryCta:
    'bg-white hover:bg-slate-100 text-black shadow-[0_6px_18px_rgba(255,255,255,0.22)]',
  primaryCtaIcon: 'fill-black text-black',
  itemIdle: 'bg-[#131d31] hover:bg-[#1a2740] border-white/12',
  itemActive: 'bg-[#1e2d4a] border-sky-400/60 shadow-lg',
  modalBackdrop: 'bg-[#060911]/[0.96] text-white',
  miniPlayer:
    'bg-[#131d33] hover:bg-[#192540] border-white/22 shadow-2xl',
  toast: 'bg-[#0b1120] text-white border-white/25',
  scrubber: 'car-scrubber',
};

export function getCarTheme(isLight: boolean): CarThemeTokens {
  return isLight ? LIGHT_THEME : DARK_THEME;
}
