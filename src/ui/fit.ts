import type { CSSProperties } from 'react';
import { graphemes } from '../lib/name';
/** 長い名前でも1行に収まる文字の大きさ（CSS 側で --n を使って計算する） */
export const fit = (text: string) => ({ '--n': graphemes(text).reduce((n, g) => n + (/^[WM@%]$/.test(g) ? 1 : /^[A-Zmw&]$/.test(g) ? 0.82 : /^[\x20-\x7e\uff61-\uff9f]$/.test(g) ? 0.64 : 1), 0).toFixed(2) }) as CSSProperties;
