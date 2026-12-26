import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisonState,observeIntegration} from '../lib/close-exposure.ts';

test('waiting, incomplete data, request errors and rendered results are distinct',()=>{
  assert.equal(comparisonState(false,true,false,false),null);
  assert.equal(comparisonState(false,false,false,false),'t2_missing');
  assert.equal(comparisonState(false,false,false,true),'t2_error');
  assert.equal(comparisonState(false,false,true,false),'t2_partial');
  assert.equal(comparisonState(true,false,false,false),'t2_ready');
});

test('dialog exposure ignores hidden, obstructed, stale and repeated observations',t=>{
  const node={isConnected:true};
  let hit=node;
  const dialog={isConnected:true,open:true,contains:n=>n===node,querySelector:s=>s.includes('kr-option')?node:null};
  let notify;
  const doc=Object.assign(new EventTarget(),{documentElement:{dataset:{}},visibilityState:'visible',
    hasFocus:()=>true,elementFromPoint:()=>hit,querySelectorAll:()=>[]});
  class Observer {
    constructor(callback){notify=callback}
    observe(){}
    unobserve(){}
    disconnect(){}
  }
  for(const [key,value] of Object.entries({document:doc,window:new EventTarget(),IntersectionObserver:Observer})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>old?Object.defineProperty(globalThis,key,old):Reflect.deleteProperty(globalThis,key));
  }
  const calls=[],seen=new Set();
  const start=()=>observeIntegration(dialog,'t2_option_seen',false,seen,n=>calls.push(n));
  const stop=start();
  const fire=(ratio=0.5,fn=notify)=>fn([{target:node,isIntersecting:true,intersectionRatio:ratio,
    intersectionRect:{x:0,y:0,width:100,height:20}}]);
  fire(.49);
  doc.visibilityState='hidden';fire();
  doc.visibilityState='visible';dialog.open=false;fire();
  dialog.open=true;hit=null;fire();
  hit=node;node.isConnected=false;fire();
  node.isConnected=true;doc.documentElement.dataset.koretailIntro='open';fire();
  doc.documentElement.dataset.koretailIntro='complete';
  assert.deepEqual(calls,[]);
  const old=notify;
  doc.dispatchEvent(new Event('visibilitychange'));
  fire(1,old);
  assert.deepEqual(calls,[]);
  fire();fire();
  stop();fire();
  assert.deepEqual(calls,['t2_option_seen']);
  seen.clear();
  const stopAgain=start();fire();stopAgain();
  assert.deepEqual(calls,['t2_option_seen','t2_option_seen']);
});
