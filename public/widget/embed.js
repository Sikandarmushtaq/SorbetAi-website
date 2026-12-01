/* Bellbee universal embed loader — no dependencies. */
(() => {
  'use strict';
  const script = document.currentScript;
  if (!script || window.__bellbeeWidgetMounted) return;
  const key = (script.dataset.widgetKey || '').trim();
  if (!key || !/^https?:$/.test(window.location.protocol)) return;
  const url = new URL('./widget.html', script.src);
  if (!/^https?:$/.test(url.protocol)) return;
  window.__bellbeeWidgetMounted = true;
  const demo = script.dataset.demo === 'true';
  const position = script.dataset.position === 'left' ? 'left' : 'right';
  url.searchParams.set('key', key);
  url.searchParams.set('parent_origin', window.location.origin);
  url.searchParams.set('position', position);
  if (demo) {
    url.searchParams.set('demo', 'true');
    for (const field of ['businessName', 'greeting', 'brandColor', 'replyTime', 'iconUrl']) {
      if (script.dataset[field]) url.searchParams.set(field, script.dataset[field]);
    }
    if (script.dataset.quickReplies) url.searchParams.set('quickReplies', script.dataset.quickReplies);
  }
  const frame = document.createElement('iframe');
  frame.title = 'Bellbee website chat';
  frame.src = url.href;
  frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  frame.setAttribute('aria-label', 'Bellbee chat widget');
  const style = (name, value) => frame.style.setProperty(name, value, 'important');
  for (const [name, value] of Object.entries({position:'fixed', border:'0', padding:'0', margin:'0', background:'transparent', display:'block', 'z-index':'2147483000', 'max-width':'none', 'max-height':'none', 'box-shadow':'none', 'color-scheme':'light'})) style(name, value);
  let opened = false;
  let side = position;
  function resize() {
    const mobile = window.innerWidth <= 480;
    style('left', side === 'left' ? (opened && mobile ? '0' : '12px') : 'auto');
    style('right', side === 'right' ? (opened && mobile ? '0' : '12px') : 'auto');
    style('bottom', opened && mobile ? '0' : '12px');
    style('width', opened ? (mobile ? '100vw' : 'min(420px, calc(100vw - 24px))') : '80px');
    style('height', opened ? (mobile ? '100dvh' : 'min(690px, calc(100dvh - 24px))') : '80px');
    if (frame.contentWindow) frame.contentWindow.postMessage({namespace:'bellbee-widget-v1',type:'viewport',mobile},url.origin);
  }
  function receive(event) {
    if (event.source !== frame.contentWindow || event.origin !== url.origin) return;
    const data = event.data;
    if (!data || data.namespace !== 'bellbee-widget-v1') return;
    if (data.type === 'resize' && typeof data.open === 'boolean') {
      opened = data.open;
      if (data.position === 'left' || data.position === 'right') side = data.position;
      resize();
    }
  }
  frame.addEventListener('load', resize);
  window.addEventListener('message', receive);
  window.addEventListener('resize', resize, {passive:true});
  function mount() { document.body.appendChild(frame); resize(); }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount, {once:true});
})();
