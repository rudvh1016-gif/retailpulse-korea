/** Distinguish the airport's explicit not-yet-available HTML from other HTML errors. */
export async function isUnpublishedTransferWorkbook(response: Response, requestedUrl: string): Promise<boolean> {
  if (response.status !== 200 || response.url !== requestedUrl
    || !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') ?? '')
    || response.headers.has('content-disposition') || !response.body) return false;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 2048) return false;
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
    return /<title>파일을 열수 없습니다<\/title>/.test(html) && /alert\('첨부파일이 없습니다'\);/.test(html);
  } finally {
    await reader.cancel();
  }
}
