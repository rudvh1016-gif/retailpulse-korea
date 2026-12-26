// Plain text only. The first-use screen must never follow links or fetch fonts.
export function offlinePrivacyText(html) {
  const body=html.match(/<main id="content">([\s\S]+?)<\/main>/)?.[1];
  if (!body || !html.includes('data-policy="published"') || !html.includes('data-scope="iphone"')) {
    throw new Error('A published iPhone privacy notice is required');
  }
  const text=body.replace(/<a href="([^"]+)">([^<]+)<\/a>/g,(_,url,label)=>{
    if(url==='mailto:'+label)return label;
    const target=new URL(url,'https://koretaildata.com');
    if(target.protocol!=='https:')throw new Error('Unexpected privacy reference');
    return label+' ('+target.href+')';
  }).replace(/<h2 id="connection">/g,'').replace(/<\/(?:p|h1|h2|li)>/g,'\n\n').replace(/<\/?(?:h1|h2|p|strong|ul|li)>/g,'')
    .replace(/\n{3,}/g,'\n\n').replaceAll('&amp;','&').trim();
  if (/[<>]/.test(text) || !text.includes('개인정보 보호 담당자와 문의처') || !text.includes('@gmail.com')) {
    throw new Error('Incomplete offline iPhone privacy notice');
  }
  return text+'\n';
}
