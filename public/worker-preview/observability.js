/* Visiting an ordinary page never starts a recording. Only a staff test window
   opened by the facilitator opts in, for that document's lifetime. */
(function () {
  const cfg = document.currentScript?.dataset;
  if (!cfg || new URLSearchParams(location.search).get('uxTest') !== '1') return;
  function load(src, ready) {
    const script = document.createElement('script');
    script.crossOrigin = 'anonymous';
    script.src = src;
    if (ready) script.addEventListener('load', ready, {once:true});
    document.head.append(script);
  }
  if (/^[a-f0-9]{32}$/i.test(cfg.sentry || '')) {
    load('https://js.sentry-cdn.com/' + cfg.sentry + '.min.js');
  }
  if (/^[a-z0-9]{32}$/i.test(cfg.amplitude || '')) {
    load('https://cdn.amplitude.com/script/' + cfg.amplitude + '.js', function(){
      if (!window.amplitude || !window.sessionReplay?.plugin) return;
      window.amplitude.add(window.sessionReplay.plugin({sampleRate:1, privacyConfig:{defaultMaskLevel:'heavy'}}));
      window.amplitude.init(cfg.amplitude, {autocapture:{pageViews:true,sessions:true,elementInteractions:true,formInteractions:false,networkTracking:false}});
    });
  }
})();
