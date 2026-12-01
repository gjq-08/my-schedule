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
  {
    id: 'liquid-glass',
    name: '液态玻璃',
    desc: '暖纸 · 悬浮玻璃与高光',
    metaColor: '#F3F2ED',
    statusBarColor: '#F3F2ED',
    lightIcons: true,
    swatches: ['#25414A', '#E4EFEB', '#F3F2ED', '#FFFFFF'],
  },
  {
    id: 'neo-brutalist',
    name: '新野兽派',
    desc: '粗黑边 · 硬阴影 · 荧光撞色',
    metaColor: '#000000',
    statusBarColor: '#000000',
    lightIcons: false,
    swatches: ['#000000', '#FF006E', '#CCFF00', '#00D9FF'],
  },
];

export function getTheme(id) {
  return THEMES.find(t => t.id === id) || THEMES[0];
}