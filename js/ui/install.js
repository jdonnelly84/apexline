// Upright-phone cover: "turn sideways", plus Home Screen steps while the game is still running in a browser on iPhone.
import { h } from './util.js';
import { icon } from './art.js';

const ua = navigator.userAgent;
export const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone),(display-mode: fullscreen)').matches;
export const isIPhone = () => /iP(hone|ad|od)/.test(ua);
// Other browsers and the browsers built into apps. Some in-app pages look exactly like Safari, so the steps cover that case in words too.
export const notSafari = () => isIPhone() && (!/Safari\//.test(ua) || /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|FBAN|FBAV|Instagram|Line\//.test(ua));

const address = () => location.origin + location.pathname.replace(/index\.html$/, '');
async function copy(b) {
  try { await navigator.clipboard.writeText(address()); b.textContent = 'Link copied'; }
  catch { b.textContent = address().replace(/^https?:\/\//, ''); }
  setTimeout(() => { b.textContent = 'Copy link'; }, 6000);
}

export function uprightCover(playing) {
  const turn = h('div.turn', icon('rotate', 64), h('h1', 'Turn your phone sideways'), h('p', 'Screen not turning? Swipe down from the top right corner and switch off the rotation lock.'));
  const el = h('div.rotate', turn);
  if (!isIPhone() || standalone()) return el;
  const cp = h('button.btn', { type: 'button', onclick: () => copy(cp) }, 'Copy link');
  const other = notSafari();
  el.append(h('div.install', h('h1', 'Add Apexline to your Home Screen'),
    other ? h('p.warnline', 'This is not Safari. Copy the link and paste it into Safari first.') : null,
    h('ol',
      h('li', h('b', 'Tap the three dots'), ' beside the address, then ', h('b', 'Share'), '. If you can see the Share button already, tap that.'),
      h('li', 'Scroll down and tap ', h('b', 'Add to Home Screen'), '. You may need to tap View More first.'),
      h('li', 'Keep ', h('b', 'Open as Web App'), ' switched on, then tap ', h('b', 'Add'), '.')),
    h('p', h('b', 'Not in the list? '), 'You may be in another app’s browser. Copy the link and paste it into Safari. Or tap Edit Actions at the bottom of the list and add it.'),
    cp, h('p.or', 'Or play right here: turn your phone sideways.')));
  // Mid-race, an upright phone only needs telling to turn back.
  const mq = matchMedia('(orientation:portrait)'), set = () => el.classList.toggle('guide', !playing());
  mq.addEventListener('change', set); set();
  return el;
}
