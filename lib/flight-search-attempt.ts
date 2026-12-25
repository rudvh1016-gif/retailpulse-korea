// A search starts with the first nonblank input. Only classify the first
// Enter or blur before clearing. Never retain the text or the result count.
export function flightSearchAttempt(send:(action:'flight_search'|'flight_match'|'flight_empty')=>void) {
  let pending=false;
  return {
    edit(hadText:boolean,hasText:boolean) {
      if (!hasText) pending=false;
      else if (!hadText) {
        pending=true;
        send('flight_search');
      }
    },
    reset(){ pending=false; },
    finish(match:boolean|null,composing=false) {
      if (!pending || composing) return;
      pending=false;
      if (match!==null) send(match?'flight_match':'flight_empty');
    },
  };
}
