import { incheonAirportKmaGrid } from './areas';
import { buildDataGoKrUrl, normalizeDataGoKrServiceKey } from './data-go-kr.mjs';
import { expectedWeatherIssuedAt } from './collection-recovery';
import { normalizeAirportMetar,type AirportMetarAttempt } from './airport-metar-observation';
import { weatherDates,type DayForecast,type Sky } from './airport-weather-days';

export function airportForecast(body:unknown,at:string) {
  const {issuedAt,baseDate,baseTime}=expectedWeatherIssuedAt(new Date(at));
  const {nx,ny}=incheonAirportKmaGrid;
  const dates=weatherDates(at).slice(1);
  const rows=(body as {items?:{item?:Record<string,unknown>[]}})?.items?.item;
  const days=new Map<string,DayForecast>();
  const byHour=new Map<string,Map<string,string>>();
  if(!Array.isArray(rows)||rows.length>1500)return days;
  for(const row of rows){
    if(!row || row.baseDate!==baseDate || row.baseTime!==baseTime || Number(row.nx)!==nx || Number(row.ny)!==ny)return new Map<string,DayForecast>();
    const key=String(row.fcstDate)+String(row.fcstTime);
    const category=String(row.category);
    if(!/^\d{8}(?:[01]\d|2[0-3])00$/.test(key)||!['TMP','SKY','PTY'].includes(category))continue;
    const data=byHour.get(key)??new Map<string,string>();
    if(data.has(category))return new Map<string,DayForecast>();
    data.set(category,String(row.fcstValue));byHour.set(key,data);
  }
  for(const [key,data] of byHour){
    const date=dates.find(d=>d.replaceAll('-','')===key.slice(0,8));
    const raw=data.get('TMP')??'',sky=data.get('SKY'),pty=data.get('PTY');
    if(!date || !/^-?\d{1,2}(?:\.\d)?$/.test(raw)||Math.abs(Number(raw))>60)continue;
    const icon:Sky|null=pty==='1'||pty==='4'?'rain':pty==='2'?'mixed':pty==='3'?'snow':
      pty!=='0'?null:sky==='1'?'clear':sky==='3'||sky==='4'?'cloudy':null;
    if(!icon)continue;
    const value:DayForecast=days.get(date)??{issuedAt,hours:{}};
    value.hours[key.slice(8,10)]=[Number(raw),icon];days.set(date,value);
  }
  return days;
}

export async function weatherRequest(key:string,forecast:boolean,now:Date,get:typeof fetch=fetch) {
  const at=now.toISOString(),{nx,ny}=incheonAirportKmaGrid;
  const {baseDate,baseTime}=expectedWeatherIssuedAt(now);
  const url=forecast?buildDataGoKrUrl('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst',
    key,{pageNo:'1',numOfRows:'1500',dataType:'JSON',base_date:baseDate,base_time:baseTime,nx:String(nx),ny:String(ny)}):
    new URL('https://apis.data.go.kr/1360000/AmmIwxxmService/getMetar');
  if(!forecast)url.search=new URLSearchParams({ServiceKey:normalizeDataGoKrServiceKey(key),pageNo:'1',numOfRows:'100',dataType:'JSON',icao:'RKSI'}).toString();
  const days=new Map<string,DayForecast>();
  const fallback=(status:AirportMetarAttempt['status'])=>({result:{status,retrievedAt:at,observation:null} as AirportMetarAttempt,days});
  try{
    const response=await get(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!response.ok)return fallback(response.status===429?'RATE_LIMITED':[401,403].includes(response.status)?'AUTH_BLOCKED':'PROVIDER_ERROR');
    const reader=response.body?.getReader();
    if(!reader)return fallback('NO_DATA');
    let size=0,text='';
    const decoder=new TextDecoder();
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;
      if(size>1048576){await reader.cancel();return fallback('INCOMPLETE_RESPONSE');}
      text+=decoder.decode(value,{stream:true});
    }
    if(!text.trimStart().startsWith('{'))return fallback(/SERVICE_KEY|ACCESS_DENIED|LIMITED_NUMBER/.test(text)?'AUTH_BLOCKED':'SCHEMA_UNVERIFIED');
    const payload=JSON.parse(text+decoder.decode());
    if(!forecast||payload?.response?.header?.resultCode!=='00')return {result:normalizeAirportMetar({httpStatus:200,retrievedAt:at,payload}),days};
    const parsed=airportForecast(payload.response.body,at);
    if(!parsed.size)return fallback('NO_DATA');
    return {...fallback('OK'),days:parsed};
  }catch(e){return fallback(e instanceof SyntaxError?'SCHEMA_UNVERIFIED':e instanceof Error&&e.name==='TimeoutError'?'TIMEOUT':'NETWORK_ERROR');}
}
