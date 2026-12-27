/** For open, read-only panels. A successful read stops all automatic requests.
 * After two retries only a reconnect or returning to the tab can wake the reader. */
export function recoverPanel(read:(signal:AbortSignal)=>Promise<boolean>,win:EventTarget=window,doc:EventTarget & {hidden:boolean}=document){
 const controller=new AbortController();
 const {signal}=controller;
 let busy=false,done=false,attempt=0,timer:ReturnType<typeof setTimeout>;
 async function run(){
  if(signal.aborted||done||busy||doc.hidden)return;
  clearTimeout(timer);
  busy=true;
  try{done=await read(signal);}
  catch(error){
   const status=(error as {status?:number})?.status;
   done=!!status&&status>=400&&status<500;
  }finally{
   busy=false;
   if(!signal.aborted&&!done&&attempt<2)timer=setTimeout(run,attempt++===0?5000:32000);
  }
 }
 win.addEventListener('online',run);
 doc.addEventListener('visibilitychange',run);
 void run();
 return ()=>{
  controller.abort();clearTimeout(timer);
  win.removeEventListener('online',run);
  doc.removeEventListener('visibilitychange',run);
 };
}
