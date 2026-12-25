import test from 'node:test';
import assert from 'node:assert/strict';
import {flightSearchAttempt} from '../lib/flight-search-attempt';

test('one start per nonempty run, final result once, no query content',()=>{
  const log:string[]=[];
  const attempt=flightSearchAttempt(action=>log.push(action));
  attempt.edit(false,false);
  attempt.edit(false,true);
  attempt.edit(true,true);
  attempt.finish(true,true);
  attempt.finish(true);
  attempt.finish(false);
  attempt.edit(true,true);
  attempt.finish(false);
  attempt.edit(true,false);
  attempt.edit(false,true);
  attempt.finish(false);
  assert.deepEqual(log,['flight_search','flight_match','flight_search','flight_empty']);
});

test('clear, withdrawal, unknown inventory and remount cannot replay an outcome',()=>{
  const log:string[]=[];
  const attempt=flightSearchAttempt(action=>log.push(action));
  attempt.edit(false,true);
  attempt.edit(true,false);
  attempt.finish(false);
  attempt.edit(false,true);
  attempt.reset();
  attempt.finish(true);
  attempt.edit(false,true);
  attempt.finish(null);
  attempt.finish(false);
  flightSearchAttempt(action=>log.push(action)).finish(true);
  assert.deepEqual(log,['flight_search','flight_search','flight_search']);
});
