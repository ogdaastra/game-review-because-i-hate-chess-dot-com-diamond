import type { BoardTheme } from '../types/chess';

export const BOARD_THEMES: Record<
  BoardTheme,
  { name: string; light: string; dark: string; lastLight: string; lastDark: string }
> = {
  tournament: {
    name: 'Tournament Green',
    light: '#ebecd0',
    dark: '#739552',
    lastLight: '#f5f682',
    lastDark: '#b9ca43',
  },
  walnut: {
    name: 'Crafted Walnut',
    light: '#ead9be',
    dark: '#9c6c46',
    lastLight: '#f0cf7b',
    lastDark: '#c59247',
  },
  slate: {
    name: 'Alpine Slate',
    light: '#e2e6ea',
    dark: '#6d859c',
    lastLight: '#c8dceb',
    lastDark: '#7ca3c4',
  },
  olive: {
    name: 'Vintage Olive',
    light: '#e7e4d3',
    dark: '#7d875c',
    lastLight: '#ebe288',
    lastDark: '#a9b355',
  },
};
