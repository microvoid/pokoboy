import { useColorScheme } from 'react-native';

export interface Palette {
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceSecondary: string;
  heroBg: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  separator: string;
  accent: string;
  accentSoft: string;
  danger: string;
  success: string;
}

const lightPalette: Palette = {
  isDark: false,
  bg: '#F4F3EE',
  surface: '#FFFFFF',
  surfaceSecondary: '#EBE9E2',
  heroBg: '#16161B',
  text: '#141417',
  textSecondary: '#4B4B55',
  textMuted: '#7A7A85',
  separator: '#E4E2DA',
  accent: '#C8372D',
  accentSoft: '#FBEAE8',
  danger: '#C8372D',
  success: '#1D8F4E',
};

const darkPalette: Palette = {
  isDark: true,
  bg: '#0E0E11',
  surface: '#18181D',
  surfaceSecondary: '#23232A',
  heroBg: '#1C1C23',
  text: '#F5F5F7',
  textSecondary: '#B2B2BC',
  textMuted: '#7E7E8A',
  separator: '#2A2A33',
  accent: '#E05247',
  accentSoft: '#331A19',
  danger: '#F06459',
  success: '#34C773',
};

export function usePalette(): Palette {
  const scheme = useColorScheme();
  return scheme === 'dark' ? darkPalette : lightPalette;
}
