import { travelAffiliates } from '../config/travel-affiliates';

export function approvedTravelAffiliateUrl(value?:string):string|null {
 if(!value)return null;
 try{
  const url=new URL(value);
  return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;
 }catch{return null;}
}

export function TravelAffiliateRecommendations({items=travelAffiliates}:{items?:typeof travelAffiliates}) {
 const links=items.flatMap(item=>{
  const href=approvedTravelAffiliateUrl(item.href);
  return href?[{...item,href}]:[];
 });
 if(!links.length)return null;
 return <section className="travel-affiliates" aria-labelledby="travel-affiliate-title">
  <h2 data-heading="section" id="travel-affiliate-title"><span className="heading-marker" aria-hidden="true"/>여행 준비 추천</h2>
  <p>이 글의 제휴 링크를 통해 구매하면 코리테일이 수수료를 받을 수 있습니다.</p>
  <ul>{links.map(item=><li key={item.href}><a href={item.href} rel="sponsored noopener noreferrer">{item.title}</a><br/>{item.note}</li>)}</ul>
 </section>;
}
