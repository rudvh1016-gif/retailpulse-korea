import {verifyWeather, weatherReading} from '../lib/airport-weather-reading.mjs';
import {readPublic} from './check-airport-home.mjs';

try {
  const data=await readPublic('weather',(_,options)=>fetch('https://koretaildata.com/api/airport/weather',options));
  verifyWeather(data);
  const now=Date.now(), point=weatherReading(data,now);
  if(Math.abs(now-Date.parse(data.generatedAt))>120000 || !point) throw Error('WEATHER_UNAVAILABLE');
  if(point.kind==='previous') console.warn('::warning title=RKSI weather::Only an older observation is available. Check the current forecast slot.');
  console.log('RKSI',point.kind,new Date(point.at).toISOString());
} catch {
  console.error('::error title=RKSI weather::No verified temperature for the airport header. Inspect weather lease and hourly coverage.');
  process.exitCode=1;
}
