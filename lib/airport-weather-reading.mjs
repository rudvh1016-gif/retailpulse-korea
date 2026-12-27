// The public monitor and compact header must agree on what counts as current.
const hour = 3600000;
export function weatherReading(data, now) {
  if (data?.mode !== 'airport-metar' || data.station !== 'RKSI' || data.sourceId !== 'KMA_RKSI_METAR' ||
      !Number.isFinite(now)) return null;
  const obs = data.observation, temp = obs?.measurements?.airTemperature;
  const at = Date.parse(obs?.observedAt), age = now - at;
  const measured = obs?.station === 'RKSI' && obs.measurementScope === 'GROUND_OBSERVATION' &&
    temp?.unit === 'Cel' && Number.isFinite(temp.value) && Math.abs(temp.value) <= 100 &&
    age >= 0 && age < 3*hour && Math.floor((at+9*hour)/(24*hour)) === Math.floor((now+9*hour)/(24*hour));
  if (measured && data.status === 'CURRENT' && age < 90*60000)
    return {kind:'observed', value:temp.value, condition:obs.condition, at, until:at+90*60000};
  const fc = data.forecast, target = Date.parse(fc?.targetAt), issued = Date.parse(fc?.issuedAt);
  if (Number.isFinite(fc?.temperature) && Math.abs(fc.temperature)<=60 && target%hour===0 &&
      target<=now && now<target+hour && issued<=now && now-issued<12*hour)
    return {kind:'forecast', value:fc.temperature, condition:fc.condition, at:target, until:Math.min(target+hour,issued+12*hour)};
  if (measured && ['STALE','CURRENT'].includes(data.status))
    return {kind:'previous',value:temp.value,condition:obs.condition,at,until:at+3*hour};
  return null;
}

export function verifyWeather(body) {
  if(body.mode!=='airport-metar'||body.station!=='RKSI'||body.sourceId!=='KMA_RKSI_METAR'||!Number.isFinite(Date.parse(body.generatedAt)))throw Error('UNVERIFIED_RESPONSE');
  const sourceUrl=new URL(body.sourceUrl);
  if(sourceUrl.protocol!=='https:'||sourceUrl.username||sourceUrl.password)throw Error('UNVERIFIED_SOURCE');
  const observation=body.observation;
  const units={airTemperature:['Cel'],dewpointTemperature:['Cel'],qnh:['hPa'],meanWindDirection:['deg'],meanWindSpeed:['[kn_i]','m/s'],windGustSpeed:['[kn_i]','m/s'],prevailingVisibility:['m']};
  if(observation!=null&&(observation.station!=='RKSI'||observation.measurementScope!=='GROUND_OBSERVATION'
    ||typeof observation.observedAt!=='string'||!Number.isFinite(Date.parse(observation.observedAt))
    ||!observation.measurements||typeof observation.measurements!=='object'
    ||Object.entries(observation.measurements).some(([field,reading])=>{
      const value=reading;return !value||typeof value.value!=='number'||!Number.isFinite(value.value)||!units[field]?.includes(String(value.unit));
    })))throw Error('UNVERIFIED_OBSERVATION');
}
