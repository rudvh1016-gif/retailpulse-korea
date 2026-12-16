'use client';
import { useEffect, useState, useRef } from 'react';
import { loadKakao, sendHandoff } from '../lib/seller-kakao';
export function KakaoHandoff({ message }: { message: string }) {
  const [status, say] = useState(''),
    [sdk, setSdk] = useState<Awaited<ReturnType<typeof loadKakao>>>();
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = area.current!;
    let alive = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
      if (!key) {
        say('카카오톡 연결 준비 중 · 문구 복사나 기기 공유를 이용해 주세요.');
        return;
      }
      loadKakao(key)
        .then((s) => {
          if (alive) setSdk(s);
        })
        .catch(() => {
          if (alive) say('카카오톡 연결이 차단됐어요. 문구를 복사해 주세요.');
        });
    });
    observer.observe(target);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={area}>
      <button
        className="shift-primary"
        type="button"
        disabled={!sdk}
        onClick={async () => {
          if (!sdk) return;
          try {
            await sendHandoff(sdk, message);
            say('카카오톡에서 대상을 고르고 전송을 확인해 주세요.');
          } catch {
            say('공유가 중단됐어요. 문구를 복사할 수 있어요.');
          }
        }}
      >
        카카오톡으로 보내기
      </button>
      <p className="writer-help" role="status">
        {status}
      </p>
    </div>
  );
}
