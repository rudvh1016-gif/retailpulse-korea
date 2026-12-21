import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {knownProvider} from '../worker/wait-webpush.ts';
test('APNs accepts Apple push subdomains only, Android uses FCM',()=>{
 for(const host of ['web.push.apple.com','web.abc.push.apple.com','fcm.googleapis.com'])assert(knownProvider('https://'+host+'/test-endpoint'));
 for(const host of ['fakepush.apple.com','push.apple.com.example.com','web.push.apple.com.invalid','fcm.googleapis.com.other.org'])assert(!knownProvider('https://'+host+'/test-endpoint'));
});
test('worker shows the selected terminal and opens its observation, not a passenger alert',async()=>{
 const handlers={};let note,target,work;
 const self={location:{origin:'https://koretaildata.com'},registration:{async showNotification(title,data){note={title,...data}}},clients:{async openWindow(url){target=new URL(url)}},addEventListener(type,fn){handlers[type]=fn}};
 vm.runInNewContext(readFileSync('public/wait-push.js','utf8'),{self,URL});
 for(const tag of ['wait-T1','wait-T2','wait-test']){
 const message={tag,title:'코리테일',body:'테스트'};
 handlers.push({data:{json:()=>message},waitUntil(p){work=p}});await work;
 assert.equal(note.tag,tag);assert.equal(note.body,message.body);assert.equal(note.renotify,true);
 handlers.notificationclick({notification:{...note,close(){}},waitUntil(p){work=p}});await work;
 assert.equal(target.hash,tag==='wait-test'?'#wait-settings':'#kt-checkpoints');
 if(tag!=='wait-test')assert.equal(target.searchParams.get('terminal'),tag.slice(5))
 }
});
