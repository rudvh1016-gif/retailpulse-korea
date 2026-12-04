import {preload} from 'react-dom';
import type {SeoLocale} from './seo-config';

/** Preload one high-frequency Hangul or Latin/numeral
 * Pretendard slice on detail routes. Other glyphs load by Unicode range. */
export function preloadShellFont(locale: SeoLocale) {
 const font=locale==='ko' ? '/fonts/pretendard/PretendardVariable.subset.90.woff2' : '/fonts/pretendard/PretendardVariable.subset.91.woff2';
 preload(font, { as:'font', type:'font/woff2', crossOrigin:'anonymous' });
}
