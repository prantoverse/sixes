// Anonymous play analytics: random device id, country from the time zone (never the IP address),
// no names. Skipped entirely if the browser sends Do Not Track / Global Privacy Control.
const TZ_CC = {
  'Asia/Dhaka': 'BD', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK', 'Asia/Kathmandu': 'NP', 'Asia/Colombo': 'LK',
  'Asia/Thimphu': 'BT', 'Indian/Maldives': 'MV', 'Asia/Kabul': 'AF', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW', 'Asia/Bahrain': 'BH', 'Asia/Muscat': 'OM', 'Asia/Tehran': 'IR', 'Asia/Baghdad': 'IQ', 'Asia/Jerusalem': 'IL',
  'Asia/Amman': 'JO', 'Asia/Beirut': 'LB', 'Europe/Istanbul': 'TR', 'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY',
  'Asia/Jakarta': 'ID', 'Asia/Bangkok': 'TH', 'Asia/Ho_Chi_Minh': 'VN', 'Asia/Manila': 'PH', 'Asia/Yangon': 'MM', 'Asia/Hong_Kong': 'HK',
  'Asia/Shanghai': 'CN', 'Asia/Taipei': 'TW', 'Asia/Tokyo': 'JP', 'Asia/Seoul': 'KR', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU',
  'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU', 'Australia/Adelaide': 'AU', 'Pacific/Auckland': 'NZ', 'Europe/London': 'GB',
  'Europe/Dublin': 'IE', 'Europe/Paris': 'FR', 'Europe/Berlin': 'DE', 'Europe/Madrid': 'ES', 'Europe/Rome': 'IT', 'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE', 'Europe/Vienna': 'AT', 'Europe/Zurich': 'CH', 'Europe/Stockholm': 'SE', 'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK', 'Europe/Helsinki': 'FI', 'Europe/Warsaw': 'PL', 'Europe/Prague': 'CZ', 'Europe/Lisbon': 'PT',
  'Europe/Athens': 'GR', 'Europe/Bucharest': 'RO', 'Europe/Budapest': 'HU', 'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA', 'Europe/Moscow': 'RU',
  'Africa/Johannesburg': 'ZA', 'Africa/Lagos': 'NG', 'Africa/Nairobi': 'KE', 'Africa/Cairo': 'EG', 'Africa/Harare': 'ZW',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US', 'America/Phoenix': 'US',
  'America/Anchorage': 'US', 'Pacific/Honolulu': 'US', 'America/Detroit': 'US', 'America/Toronto': 'CA', 'America/Vancouver': 'CA',
  'America/Edmonton': 'CA', 'America/Winnipeg': 'CA', 'America/Halifax': 'CA', 'America/Mexico_City': 'MX', 'America/Sao_Paulo': 'BR',
  'America/Argentina/Buenos_Aires': 'AR', 'America/Bogota': 'CO', 'America/Lima': 'PE', 'America/Santiago': 'CL',
  'America/Port_of_Spain': 'TT', 'America/Barbados': 'BB', 'America/Jamaica': 'JM', 'America/Guyana': 'GY'
};
let T = null;
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
function browserName(ua) {
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'Facebook app';
  if (/Instagram/.test(ua)) return 'Instagram app';
  if (/Messenger|FBMS/.test(ua)) return 'Messenger';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser/.test(ua)) return 'Samsung';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/CriOS|Chrome/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Other';
}
export function initTracking(cfg, device, getGfx, getName) {
  const off = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  if (off || !cfg.supabaseUrl || !cfg.supabaseKey) return;
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })();
  const lang = navigator.language || '';
  const region = (lang.split('-')[1] || '').toUpperCase();
  const touch = matchMedia('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) < 768;
  let ref = ''; try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; if (ref === location.hostname) ref = ''; } catch (e) {}
  const ver = (new URL(import.meta.url).searchParams.get('v')) || 'dev';
  T = {
    cfg, getGfx, getName,
    base: { device, session: uuid(), country: TZ_CC[tz] || (region.length === 2 ? region : ''), tz, lang, platform: touch ? (small ? 'mobile' : 'tablet') : 'desktop', browser: browserName(navigator.userAgent), ref, ver },
    shown: document.visibilityState === 'visible' ? performance.now() : 0, active: 0
  };
  // visit: after the device check has picked a graphics level
  setTimeout(() => track('visit'), 3500);
  // time actually played: counted while the tab is visible, reported when it's hidden / closed
  const flush = () => {
    if (!T.shown) return;
    T.active += (performance.now() - T.shown) / 1000; T.shown = 0;
    if (T.active >= 3) { track('leave', null, { secs: Math.round(T.active) }, true); T.active = 0; }
  };
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else T.shown = performance.now(); });
  addEventListener('pagehide', flush);
}
export function track(ev, mode, data, beacon) {
  if (!T) return;
  const nm = T.getName ? (T.getName() || '').trim().slice(0, 16) : '';   // only a nickname the player chose to type in
  const body = JSON.stringify({ p: { ...T.base, ev, mode: mode || null, gfx: T.getGfx ? T.getGfx() : '', data: nm ? { ...(data || {}), name: nm } : (data || {}) } });
  try {
    fetch(T.cfg.supabaseUrl + '/rest/v1/rpc/sixes_track', {
      method: 'POST', keepalive: !!beacon, body,
      headers: { apikey: T.cfg.supabaseKey, Authorization: 'Bearer ' + T.cfg.supabaseKey, 'Content-Type': 'application/json' }
    }).catch(() => {});
  } catch (e) {}
}
