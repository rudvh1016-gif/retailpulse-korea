import { Agent } from 'undici';

// Node's 10s socket deadline used to expire before the airport adapter's
// 30s AbortSignal. Leave 10s for headers/body even on a slow connection.
export const connectTimeout = 20_000;
const airport = new Agent({ connectTimeout, autoSelectFamily: true });

export function airportFetch(request: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== 'https://apis.data.go.kr' || !url.pathname.startsWith('/B551177/')) {
      return request(input, init);
    }
    const options = { ...init, dispatcher: airport };
    return request(input, options);
  };
}
