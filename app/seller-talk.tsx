'use client';
import { useState, useRef, useEffect } from 'react';
import type { IndustryId } from '../lib/industry-ids';
const scenes = [
  [
    '시곗줄 착용감',
    '조금 조여요',
    '잘 맞아요',
    '조금 헐거워요',
    ['表带松紧怎么样？', '有点紧', '正合适', '有点松'],
    ['ベルトのきつさはいかがですか？', '少しきつい', 'ちょうどいい', '少しゆるい'],
    ['How does the strap feel?', 'A little tight', 'Just right', 'A little loose'],
  ],
  [
    '가방 크기',
    '더 작은 크기',
    '이 크기',
    '더 큰 크기',
    ['您喜欢多大的包？', '小一点', '这个大小', '大一点'],
    ['バッグのサイズはどれがよいですか？', '小さめ', 'このサイズ', '大きめ'],
    ['Which bag size do you prefer?', 'Smaller', 'This size', 'Larger'],
  ],
  [
    '선물 포장',
    '포장 희망',
    '포장 불필요',
    '상담 희망',
    ['您需要礼品包装吗？', '需要', '不需要', '想先了解一下'],
    ['ギフト包装をご希望ですか？', '希望する', '不要', '相談したい'],
    ['Would you like gift wrapping?', 'Yes', 'No', 'More information'],
  ],
  [
    '품절 대안',
    '다른 색상',
    '다른 크기',
    '비슷한 디자인',
    ['您想看看哪种替代款？', '其他颜色', '其他尺寸', '类似设计'],
    ['どんな代替品をご希望ですか？', '別の色', '別のサイズ', '似たデザイン'],
    ['Which alternative would you prefer?', 'Another colour', 'Another size', 'Similar design'],
  ],
  [
    '반지 크기 비교',
    '작은 쪽',
    '같은 크기',
    '큰 쪽',
    ['您喜欢哪种戒指尺寸？', '小一号', '一样大', '大一号'],
    ['指輪のサイズはどれがよいですか？', '小さめ', '同じサイズ', '大きめ'],
    ['Which ring size do you prefer?', 'Smaller', 'Same size', 'Larger'],
  ],
] as const;
export function SellerTalk({ industry }: { industry: IndustryId | null }) {
  const [scene, setScene] = useState(industry === 'fashion' ? 1 : industry === 'luxury' ? 0 : 3);
  const [lang, setLang] = useState<4 | 5 | 6>(4);
  const [answer, setAnswer] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    choice = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const reset = () => setAnswer(null);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('pagehide', reset);
    return () => {
      document.removeEventListener('visibilitychange', reset);
      window.removeEventListener('pagehide', reset);
    };
  }, []);
  const text = scenes[scene][lang];
  return (
    <details className="seller" data-testid="seller-talk">
      <summary>손님께 보여드리기</summary>
      <p>현장 문안·번역 검토본 · 응답은 저장하지 않아요</p>
      <select aria-label="안내 상황" ref={choice} value={scene} onChange={(e) => setScene(Number(e.target.value))}>
        {scenes.map(([name], i) => (
          <option key={name} value={i}>
            {name}
          </option>
        ))}
      </select>
      <select aria-label="손님 언어" value={lang} onChange={(e) => setLang(Number(e.target.value) as typeof lang)}>
        {['중국어 간체', '일본어', '영어'].map((label, i) => (
          <option key={label} value={i + 4}>
            {label}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        응대판 열기
      </button>
      <dialog className="seller-talk" ref={dialog} aria-label="응대판" onClose={() => setAnswer(null)}>
        <div lang={['zh-Hans', 'ja', 'en'][lang - 4]}>
          <h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{text[0]}</h2>
          {text.slice(1).map((s, i) => (
            <button type="button" key={s} aria-pressed={i === answer} onClick={() => setAnswer(i)}>
              {s}
            </button>
          ))}
        </div>
        <strong role="status">{answer !== null ? scenes[scene][answer + 1] : ''}</strong>
        <footer>
          <button type="button" onClick={() => setAnswer(null)}>
            다음 손님
          </button>
          <button
            type="button"
            onClick={() => {
              dialog.current?.close();
              choice.current?.focus();
            }}
          >
            다른 상황
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            닫기
          </button>
        </footer>
      </dialog>
    </details>
  );
}
