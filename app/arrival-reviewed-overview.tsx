import type {Lang} from './retailpulse-data';
import type {ArrivalCountry} from '../lib/arrival-allowance-guidance';
import {arrivalVerifiedDate} from '../lib/arrival-review-date';

const l=(ko:string,en:string,zh:string,ja:string)=>({ko,en,zh,ja});
type Copy=ReturnType<typeof l>;
type Summary={generalGoodsSourceIndex?:number;name:Copy;lines: [Copy,string][];note:Copy};
function amount(value:string,lang:Lang){
 const [currency,number]=value.split(' ');
 if(lang==='ko' && currency==='CNY')return number+'위안';
 if(lang==='ko' && currency==='JPY')return number+'엔';
 return value;
}
const resident=l('거주자','Residents','居民','居住者');
const nonresident=l('비거주자','Nonresidents','非居民','非居住者');
const goods=l('일반물품','General goods','一般物品','一般品');
const other=l('기타 물품','Other goods','其他物品','その他の品物');
// General passenger limits only. Do not infer a traveler's eligibility from the destination.
// Authorities are recorded by country in arrival-allowances.json. CN: article 11 of
// 进境物品关税、增值税、消费税征收办法. SG: GST Import Relief, updated 2026-11-02.
const limits:Record<string,Summary>={
 CN:{name:l('중국 본토','Mainland China','中国大陆','中国本土'),
  lines:[[{...resident,ko:'거주자 · 해외 취득품'},'CNY 5,000'],[{...nonresident,ko:'비거주자 · 중국에 남길 물품'},'CNY 2,000']],
  note:l('한도를 넘으면 초과분에 과세합니다. 나눌 수 없는 물품 한 개가 한도를 넘으면 전액 과세합니다.',
   'Adults arriving from Korea. Count goods acquired abroad for residents and goods left in China for nonresidents. Tax applies to the excess or the full value of an indivisible item over the limit. Separate rules apply under 18 or for multiple entries in 15 days.',
   '从韩国入境的普通成年旅客，居民计算境外取得的物品，非居民计算拟留在境内的物品。超额部分征税，超限的单件不可分割物品全额征税。未满18岁或15天内多次入境另有规定。',
   '韓国発の一般成人が対象。居住者は海外取得品、非居住者は中国に残す品物を合算します。超過分が課税対象で、分割できない単品が限度を超えると全額課税。18歳未満・15日以内に複数回入国する方は別基準です。')},
 JP:{name:l('일본','Japan','日本','日本'),lines:[[goods,'JPY 200,000']],
  note:l('해외 시가 합계 기준입니다. 한 개에 20만 엔을 넘는 물품은 전액 과세합니다. 술·담배·향수는 별도입니다.',
   'Based on overseas market value. A single item over ¥200,000 is taxed in full. Alcohol, tobacco and perfume have separate limits.',
   '按境外市价合计。单件超过20万日元全额征税。酒、烟和香水另计。','海外市価の合計です。1点で20万円を超える品は全額課税。酒・たばこ・香水は別枠です。')},
 VN:{name:l('베트남','Vietnam','越南','ベトナム'),lines:[[other,'VND 10,000,000']],
  note:l('세관 평가액 기준으로 초과분에 과세합니다. 여행에 필요한 개인용품은 별도입니다.',
   'The excess over the customs value limit is taxable. Necessary personal effects are separate.',
   '按海关估价，超额部分征税。旅途必需的自用品另计。','税関評価額の超過分が課税対象。旅行に必要な身の回り品は別枠です。')},
 TH:{name:l('태국','Thailand','泰国','タイ'),lines:[[l('본인 휴대품','Personal effects','个人行李','本人の携帯品'),'THB 20,000']],
  note:l('직접 휴대한 본인 사용 물품 기준입니다. 한도를 넘거나 판매용이면 세관에 신고하세요.',
   'For accompanied personal effects. Declare goods over the limit and goods for sale.',
   '限随身携带的自用品。超额或销售用途须申报。','本人が携帯する自用品が対象。超過品や販売目的の品物は申告してください。')},
 US:{name:l('미국','United States','美国','米国'),lines:[[l('거주자 귀국','Returning residents','居民返美','居住者の帰国'),'USD 800'],[l('비거주자 선물','Visitor gifts','非居民礼品','非居住者の贈答品'),'USD 100']],
  note:l('일반 귀국은 해외 48시간 이상·직전 30일 면세 미사용, 방문객 선물은 72시간 이상 체류 예정·직전 6개월 선물 면세 미사용이 기본입니다.',
   'Normally, residents need 48 hours abroad and no exemption in the prior 30 days. Visitors must plan to stay at least 72 hours and have no gift exemption in the prior six months.',
   '居民通常须在境外满48小时且前30天未使用免税额。访客须计划停留至少72小时且前6个月未使用礼品免税额。',
   '通常、居住者は海外48時間以上・過去30日間免税未利用。訪問者は72時間以上滞在予定・過去6か月間贈答品免税未利用が条件です。')},
 TW:{name:l('대만','Taiwan','台湾','台湾'),lines:[[goods,'TWD 35,000']],
  note:l('새로 구입한 본인·가정용 물품의 세관 평가액 기준입니다. 술·담배·통제품은 제외합니다.',
   'Customs value of new personal or household goods. Excludes alcohol, tobacco and controlled goods.',
   '按新购自用及家用物品的完税价格计算，不含烟酒及管制品。','新規購入した自用・家庭用品の税関評価額。酒・たばこ・規制品は除外します。')},
 HK:{name:l('홍콩','Hong Kong','香港','香港'),lines:[],
  note:l('일반물품에 수입 관세가 없습니다. 주류·담배는 별도 한도가 있고 반입 제한 품목은 신고가 필요할 수 있습니다.',
   'No general import tariff. Alcohol and tobacco have separate limits. Restricted items may require declaration.',
   '一般物品不征进口关税。烟酒另有限额，受限制物品可能需要申报。','一般品に輸入関税はありません。酒・たばこは別枠で、規制品には申告が必要な場合があります。')},
 SG:{name:l('싱가포르','Singapore','新加坡','シンガポール'),lines:[[l('해외 2일 이상','2+ days abroad','境外满2天','国外2日以上'),'SGD 500'],[l('해외 2일 미만','Under 2 days','境外不足2天','国外2日未満'),'SGD 100']],
  note:l('신규 취득품의 GST 면제액입니다. 출국일부터 귀국 전날까지 세며 초과분에 GST가 붙습니다. 술·담배와 일부 체류증 소지자는 제외됩니다.',
   'GST relief on new goods. Count departure day through the day before return. GST applies to the excess. Excludes alcohol, tobacco and certain pass holders.',
   '新购物品的消费税减免额。从离境日算到返回前一天，超额部分征税。烟酒及部分准证持有人不适用。',
   '新規取得品のGST免除額。出国日から帰国前日までを数え、超過分にGSTがかかります。酒・たばこ、一部のパス保有者は対象外です。')},
 AU:{name:l('호주','Australia','澳大利亚','オーストラリア'),lines:[[l('만 18세 이상','Age 18+','满18岁','18歳以上'),'AUD 900'],[l('만 18세 미만','Under 18','未满18岁','18歳未満'),'AUD 450']],
  note:l('일반물품 한도를 넘으면 해당 품목군 전체에 세금이 부과될 수 있습니다.',
   'Exceeding the allowance may make the entire category of goods taxable.',
   '超过限额可能对该类全部物品征税。','限度を超えると、その区分の全品が課税対象になる場合があります。')},
 CA:{name:l('캐나다','Canada','加拿大','カナダ'),lines:[[l('해외 24~48시간 미만','24 to under 48 h','满24小时不足48小时','24時間以上48時間未満'),'CAD 200'],[l('해외 48시간 이상','48+ hours abroad','境外满48小时','国外48時間以上'),'CAD 800']],
  note:l('거주자 귀국 기준입니다. 24시간 미만은 일반 면세가 없고, 200달러 한도 초과 시 전액, 800달러 한도 초과 시 초과분에 과세합니다.',
   'Returning residents only. No general exemption under 24 hours. If over CAD 200, the full amount is taxable under that tier. At the CAD 800 tier only the excess is taxable.',
   '限居民返加。未满24小时无一般免税额。200加元档超限全额征税，800加元档只征超额部分。',
   '居住者の帰国時が対象。24時間未満は一般免税なし。200カナダドル枠の超過は全額、800カナダドル枠では超過分が課税対象です。')},
 PH:{generalGoodsSourceIndex:0,name:l('필리핀','Philippines','菲律宾','フィリピン'),lines:[[goods,'PHP 10,000']],
  note:l('비상업용 동반 물품의 FOB/FCA 가격 기준입니다. 주류·담배와 귀국자 특례는 별도 확인이 필요합니다.',
   'FOB/FCA value of accompanying noncommercial goods. Check alcohol, tobacco and returning resident rules separately.',
   '按非商业随行物品的FOB/FCA价格计算。烟酒和回国居民特例须另行确认。','非商用の携帯品のFOB/FCA価格が基準。酒・たばこや帰国者の特例は別途確認してください。')},
 MY:{generalGoodsSourceIndex:2,name:l('말레이시아','Malaysia','马来西亚','マレーシア'),lines:[[other,'MYR 1,000']],
  note:l('지정 공항 입국 시 별도 품목을 제외한 금액입니다. 체류 요건과 의류·신발·식품 한도는 따로 확인하세요.',
   'Eligible air arrivals only. Check stay requirements and separate clothing, footwear and food limits.',
   '限符合条件的航空入境旅客。须另查停留条件和服装、鞋类、食品限额。','対象空港への入国時のみ。滞在条件と衣類・靴・食品の限度は別途確認してください。')}
};

export function ArrivalReviewedOverview({countries,lang='ko'}:{lang?:Lang;countries:readonly ArrivalCountry[]}){
 return <section className="arrival-reviewed-overview" aria-labelledby="arrival-reviewed-title" lang={lang} data-testid="arrival-reviewed-overview">
  <h3 id="arrival-reviewed-title">{l('국가별 면세 한도와 과세 기준','Duty-free limits by destination','各地免税额度和征税规则','国・地域別の免税枠と課税基準')[lang]}</h3>
  <p>{l('개인 사용 기준입니다. 국가를 선택하면 여행 조건과 품목별 한도를 확인할 수 있습니다.','For personal use. Select a destination to check individual conditions and item limits.','仅限自用。选择目的地查看适用条件和各类物品限额。','個人使用が対象です。渡航先を選ぶと条件や品目別の限度を確認できます。')[lang]}</p>
  <ul>{countries.map(country=>{
   const entry=limits[country.id];
   // PH and MY have a narrower source check for general goods only.
   const reviewed=arrivalVerifiedDate(country) || (entry?.generalGoodsSourceIndex!==undefined && country.sources[entry.generalGoodsSourceIndex]);
   return <li key={country.id} data-country={country.id}>
    <h4>{entry?.name[lang]??country.name}</h4>
    {entry&&reviewed?<>{entry.lines.map(([label,value])=><div className="arrival-limit" key={label.ko}>
     <span>{label[lang]}</span><strong>{amount(value,lang)}</strong>
    </div>)}<p>{entry.note[lang]}</p>
    {country.id==='CN'&&lang==='ko'&&<small>한국발 일반 성인 기준 · 만 18세 미만 또는 15일 내 2회 이상 입국 시 별도 기준</small>}</>:<p>{l('적용 기준 확인 필요','Eligibility needs checking','适用条件待确认','適用条件の確認が必要です')[lang]}</p>}
   </li>;
  })}</ul>
 </section>;
}
