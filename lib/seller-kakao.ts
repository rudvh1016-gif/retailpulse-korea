export const teamUrl = 'https://koretaildata.com/ko?insight=briefing&via=team';
interface KakaoSdk {
  isInitialized(): boolean;
  init: (key: string) => void;
  Share: {
    sendDefault: (args: {
      objectType: 'text';
      text: string;
      link: { webUrl: string; mobileWebUrl: string };
      buttonTitle: string;
    }) => unknown;
  };
}
type KakaoWindow = Window & { Kakao?: KakaoSdk };
let loading: Promise<KakaoSdk> | undefined;
export function loadKakao(key: string) {
  if (!/^[a-f0-9]{32}$/i.test(key)) return Promise.reject(new Error('unavailable'));
  if (!loading)
    loading = new Promise<KakaoSdk>((resolve, reject) => {
      function ready() {
        try {
          const sdk = (window as KakaoWindow).Kakao;
          if (!sdk?.Share?.sendDefault) throw new Error('unsupported');
          if (!sdk.isInitialized()) sdk.init(key);
          resolve(sdk);
        } catch {
          reject(new Error('unavailable'));
        }
      }
      if ((window as KakaoWindow).Kakao) return ready();
      const script = document.createElement('script');
      script.src = 'https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js';
      script.integrity = 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj';
      script.crossOrigin = 'anonymous';
      script.referrerPolicy = 'no-referrer';
      script.async = true;
      script.onload = ready;
      script.onerror = () => reject(new Error('blocked'));
      document.head.appendChild(script);
    }).catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}
export function sendHandoff(kakao: KakaoSdk, text: string) {
  if (!text.trim() || text.length > 200 || text.includes('http://') || text.includes('https://'))
    throw new Error('invalid_text');
  return kakao.Share.sendDefault({
    objectType: 'text',
    text,
    buttonTitle: '내 근무시간으로 보기',
    link: { webUrl: teamUrl, mobileWebUrl: teamUrl },
  });
}
