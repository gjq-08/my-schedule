// themes.js - 界面主题清单（默认主题不设 data-theme，其余主题在 css/themes.css 中覆盖 token）
export const DEFAULT_THEME = 'qingkong';

export const THEMES = [
  {
    id: DEFAULT_THEME,
    name: '活力晴空蓝',
    desc: '默认 · 清爽蓝白',
    metaColor: '#F3F7FC',
    statusBarColor: '#F3F7FC',
    lightIcons: true,
    swatches: ['#2671C6', '#3B91EA', '#DCEEFF', '#F3F7FC'],
  },
  {
    id: 'soft-utility',
    name: '柔和工具风',
    desc: '深海青 · 薄荷与杏色区分状态',
    metaColor: '#F4F8F6',
    statusBarColor: '#F4F8F6',
    lightIcons: true,
    swatches: ['#2D5B63', '#A9D8CC', '#F3C98B', '#F4F8F6'],
  },
  {
    id: 'comic-style',
    name: '漫画风格',
    desc: '墨线 · 网点 · 高饱和分镜',
    metaColor: '#FFFEF0',
    statusBarColor: '#FFFEF0',
    lightIcons: true,
    swatches: ['#1A1A1A', '#FF3333', '#FFCC00', '#FFFEF0'],
  },
];

export function getTheme(id) {
  return THEMES.find(t => t.id === id) || THEMES[0];
}