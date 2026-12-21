/**
 * Centralized theme configuration for Agent Platform.
 * All colors are defined here — update this file to change the entire look.
 *
 * Primary palette: soft lavender purple
 */

export type ThemeMode = 'dark' | 'light';

// ========== Shared Colors (same in both themes) ==========
const shared = {
  // ========== Trace Node Colors ==========
  traceAgent: '#9b7ec4',
  traceWorkflow: '#7b5ea7',
  traceSkill: '#6db3b0',
  traceTool: '#d4956b',

  // ========== Semantic Colors ==========
  success: '#52c41a',
  error: '#ff4d4f',
  warning: '#faad14',
} as const;

// ========== Light Theme ==========
const light = {
  primary: '#9b7ec4',
  primaryLight: '#c4b0e0',
  primaryDark: '#7b5ea7',
  primaryBg: '#f5f0fa',

  border: '#f0f0f0',
  bgLight: '#f5f5f5',
  bgPage: '#fafafa',
  bgWhite: '#ffffff',
  bgHover: 'rgba(0, 0, 0, 0.04)',
  textPrimary: '#333333',
  textSecondary: '#666666',
  textMuted: '#999999',
  textTertiary: '#bfbfbf',
  codeBg: '#1e1e1e',
  codeText: '#d4d4d4',

  antd: {
    colorPrimary: '#9b7ec4',
    borderRadius: 8,
  },
} as const;

// ========== Dark Theme ==========
const dark = {
  primary: '#b39ddb',
  primaryLight: '#7c5cbf',
  primaryDark: '#5e3fa8',
  primaryBg: '#2a2040',

  border: '#333333',
  bgLight: '#1e1e1e',
  bgPage: '#141414',
  bgWhite: '#1a1a1a',
  bgHover: 'rgba(255, 255, 255, 0.06)',
  textPrimary: '#e0e0e0',
  textSecondary: '#a0a0a0',
  textMuted: '#707070',
  textTertiary: '#555555',
  codeBg: '#0d0d0d',
  codeText: '#d4d4d4',

  antd: {
    colorPrimary: '#b39ddb',
    borderRadius: 8,
  },
} as const;

const themes = { light, dark, shared } as const;

/** Combined light theme (backward-compatible default export for inline styles) */
const theme = { ...shared, ...light } as const;

export { theme };
export default themes;

