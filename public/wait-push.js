// Notifications only. No navigation interception or offline flight data.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('push', event => {
 let note;
 try { note=event.data.json(); } catch { note=null; }
 if(!note||!['wait-T1','wait-T2','wait-test'].includes(note.tag))return;
 event.waitUntil(self.registration.showNotification(note.title,{
  tag:note.tag,body:note.body,lang:'ko',renotify:true,icon:'/icon-192-20261216.png',
 }));
});
self.addEventListener('notificationclick', event => {
 event.notification.close();
 const target=new URL('/ko?entry=glance',self.location.origin);
 const terminal=event.notification.tag.slice(5);
 if(terminal==='T1'||terminal==='T2')target.searchParams.set('terminal',terminal);
 target.hash=terminal==='test'?'wait-settings':'kt-checkpoints';
 event.waitUntil(self.clients.openWindow(target.href));
});
