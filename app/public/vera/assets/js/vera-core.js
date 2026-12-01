/* VERA core — the engine room. Pure data + functions, no DOM.
   Everything here is shared by the app shell and the ledger via window.__VERAC.
   Public lens only: nothing in this file fetches anything. */
(function () {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return n == null || isNaN(n) ? '—' : '$' + Math.round(+n).toLocaleString('en-US'); }
  function num(n, d) { return n == null || isNaN(n) ? '—' : (+n).toFixed(d == null ? 0 : d); }
  function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); var m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  /* The public feed is data, not executable link markup. These exact hosts
     are the only external destinations presently evidenced by the live
     sanitized feed, its fixture, and VERA's public-record citations. Keep
     this list intentionally boring: adding a source requires an explicit
     review, rather than turning an upstream string into a browser link. */
  var TRUSTED_URL_HOSTS = {
    listing: [
      'github.com', 'newyork.craigslist.org', 'streeteasy.com',
      'www.openigloo.com', 'www.reddit.com',
    ],
    image: [
      'd15up2qb2e3glz.cloudfront.net', 'd206qjx0felmzj.cloudfront.net',
      'images.craigslist.org', 'photos.zillowstatic.com',
    ],
    citation: [
      'a810-bisweb.nyc.gov', 'a836-acris.nyc.gov', 'ag.ny.gov', 'appext20.dos.ny.gov',
      'geosearch.planninglabs.nyc', 'hcr.ny.gov', 'hpdonline.nyc.gov',
      'huggingface.co', 'portal.311.nyc.gov', 'whoownswhat.justfix.org',
      'www.nyc.gov', 'www.nysenate.gov', 'zola.planning.nyc.gov',
      /* New Jersey: the state, the two county record rooms, and the nine
         towns' own rent offices. Every one opened and loaded on 2026-11-28. */
      'www.nj.gov', 'pub.njleg.gov', 'www-dobi.nj.gov', 'serviceportal.dca.nj.gov', 'evictionguide.dca.nj.gov',
      'acclaim.hcnj.us', 'bclrs.co.bergen.nj.us', 'rentcontrol.jcnj.org',
      'jerseycitynj-energovpub.tylerhost.net', 'www.jerseycitynj.gov', 'www.hobokennj.gov',
      'www.ucnj.com', 'www.westnewyorknj.org', 'www.northbergen.org', 'www.guttenbergnj.org',
      'www.fortleenj.org', 'www.edgewaternj.org',
    ],
  };

  function trustedURL(value, kind) {
    if (typeof value !== 'string' || !TRUSTED_URL_HOSTS[kind]) return null;
    try {
      var parsed = new URL(value);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null;
      if (TRUSTED_URL_HOSTS[kind].indexOf(parsed.hostname.toLowerCase()) === -1) return null;
      return parsed.href;
    } catch (e) { return null; }
  }
  function timeago(iso) {
    if (!iso) return '—';
    var ms = Date.now() - new Date(iso).getTime();
    if (isNaN(ms)) return '—';
    var h = ms / 3.6e6;
    if (h < 1) return Math.max(1, Math.round(h * 60)) + 'm ago';
    if (h < 48) return Math.round(h) + 'h ago';
    // Whole days, counted the same way the old-data notice counts them.
    return Math.floor(h / 24) + 'd ago';
  }

  /* The sharper copy of a listing photo, where the source publishes one. Craigslist
     serves every photo at 600 and at 1200 wide; the feed carries the 600. */
  function sharpPhoto(url) {
    return typeof url === 'string' && url.indexOf('https://images.craigslist.org/') === 0
      ? url.replace(/_600x450\.jpg$/, '_1200x900.jpg') : url;
  }
  function plainPhoto(url) {
    return typeof url === 'string' ? url.replace(/_1200x900\.jpg$/, '_600x450.jpg') : url;
  }

  /* A good grade can sit beside open violations, because the grade weighs serious ones.
     Say the count next to the grade so the word never hides it. */
  function openViolationNote(l) {
    if (!l || !hasMatchedRecord(l)) return '';
    var open = +l.hpd_open_violations || 0, serious = +l.serious_open_violations || 0;
    if (open <= 0) return '';
    return open + ' open violation' + (open === 1 ? '' : 's') + ' on file, ' + (serious > 0 ? serious + ' serious' : 'none serious');
  }

  /* The verdict in plain words, the same everywhere it is shown. */
  function verdictWord(l) {
    var rec = String((l && l.recommendation) || '').toLowerCase();
    if (isScam(l)) return 'Looks like a scam';
    if (isFullFit(l)) return rec === 'pursue' ? 'Passed our checks' : 'Passed · go carefully';
    return rec === 'skip' ? 'Ruled out' : 'Needs a closer look';
  }

  /* ---------- price brackets (the hunt's three lanes) ---------- */

  var BRACKETS = [
    { id: 'b1', label: '≤ $2,000', lo: 0, hi: 2000 },
    { id: 'b2', label: '$2,001–2,500', lo: 2001, hi: 2500 },
    { id: 'b3', label: '$2,501–3,000', lo: 2501, hi: 3000 },
  ];

  function bracketOf(rent) {
    var r = +rent || 0;
    if (!r) return null;
    for (var i = 0; i < BRACKETS.length; i++) if (r >= BRACKETS[i].lo && r <= BRACKETS[i].hi) return BRACKETS[i].id;
    return 'out';
  }

  /* ---------- focus areas ---------- */

  var AREAS = [
    { id: 'dtm', borough: 'manhattan', label: 'Downtown MHTN', match: ['lower east side', 'east village', 'alphabet city', 'greenwich village', 'west village', 'soho', 'noho', 'nolita', 'little italy', 'chinatown', 'two bridges', 'tribeca', 'financial district', 'fidi', 'bowery', 'civic center', 'battery park', 'stuyvesant town', 'stuytown', 'gramercy', 'union square', 'flatiron', 'kips bay', 'murray hill'] },
    { id: 'chelsea', borough: 'manhattan', label: 'Chelsea', match: ['chelsea', 'hudson yards', 'meatpacking'] },
    { id: 'ues', borough: 'manhattan', label: 'Upper East Side', match: ['upper east side', 'yorkville', 'lenox hill', 'carnegie hill'] },
    { id: 'uws', borough: 'manhattan', label: 'Upper West Side', match: ['upper west side', 'manhattan valley', 'lincoln square'] },
    { id: 'harlem', borough: 'manhattan', label: 'Harlem', match: ['harlem', 'east harlem', 'spanish harlem', 'south harlem', 'central harlem', 'west harlem', 'manhattanville', 'hamilton heights', 'sugar hill'] },
    { id: 'gpt', borough: 'brooklyn', label: 'Greenpoint', match: ['greenpoint'] },
    { id: 'wburg', borough: 'brooklyn', label: 'Williamsburg', match: ['williamsburg'] },
    { id: 'ewburg', borough: 'brooklyn', label: 'E Williamsburg', match: ['east williamsburg', 'bushwick border'] },
  ];

  function areaOf(l) {
    var h = String(l.neighborhood || '').toLowerCase();
    if (!h) return null;
    /* Every area sits in one borough. Queens has its own Murray Hill, in
       Flushing, and it is not Downtown Manhattan. */
    var region = regionOf(l);
    /* East Williamsburg must win before Williamsburg's substring does */
    if (h.indexOf('east williamsburg') > -1) return !region || region === 'brooklyn' ? 'ewburg' : null;
    for (var i = 0; i < AREAS.length; i++) {
      if (region && region !== AREAS[i].borough) continue;
      for (var j = 0; j < AREAS[i].match.length; j++) {
        if (h.indexOf(AREAS[i].match[j]) > -1) return AREAS[i].id;
      }
    }
    return null;
  }

  /* ---------- subway proximity (client-side; distances are ≈) ---------- */

  var LINE_COLORS = { '1': '#EE352E', '2': '#EE352E', '3': '#EE352E', '4': '#00933C', '5': '#00933C', '6': '#00933C', '7': '#B933AD', 'A': '#0039A6', 'C': '#0039A6', 'E': '#0039A6', 'B': '#FF6319', 'D': '#FF6319', 'F': '#FF6319', 'M': '#FF6319', 'G': '#6CBE45', 'J': '#996633', 'Z': '#996633', 'L': '#A7A9AC', 'N': '#FCCC0A', 'Q': '#FCCC0A', 'R': '#FCCC0A', 'W': '#FCCC0A', 'S': '#808183' };

  var STATIONS = [
    /* downtown manhattan */
    ['Delancey–Essex', 'F J M Z', 40.7183, -73.9881], ['2 Av', 'F', 40.7231, -73.9899], ['Bowery', 'J Z', 40.7203, -73.9939],
    ['Grand St', 'B D', 40.7182, -73.9937], ['East Broadway', 'F', 40.7139, -73.9902], ['Canal St', 'N Q R W J Z 6', 40.7185, -74.0009],
    ['Spring St', '6', 40.7223, -73.9973], ['Prince St', 'N R W', 40.7243, -73.9977], ['Broadway–Lafayette', 'B D F M 6', 40.7254, -73.9962],
    ['Astor Pl', '6', 40.7300, -73.9911], ['8 St–NYU', 'N R W', 40.7303, -73.9926], ['W 4 St', 'A C E B D F M', 40.7323, -74.0003],
    ['Christopher St', '1', 40.7334, -74.0029], ['Houston St', '1', 40.7284, -74.0054], ['Union Sq', '4 5 6 N Q R W L', 40.7359, -73.9906],
    ['1 Av', 'L', 40.7308, -73.9817], ['3 Av', 'L', 40.7326, -73.9860], ['Chambers St', '1 2 3 A C', 40.7150, -74.0093],
    ['Fulton St', '2 3 4 5 A C J Z', 40.7101, -74.0080], ['Wall St', '4 5 2 3', 40.7069, -74.0091], ['City Hall', 'R W', 40.7133, -74.0067],
    ['Franklin St', '1', 40.7192, -74.0067], ['23 St', '6', 40.7398, -73.9866], ['28 St', '6', 40.7434, -73.9841], ['33 St', '6', 40.7461, -73.9820],
    /* chelsea */
    ['14 St', 'A C E L', 40.7402, -74.0019], ['14 St', '1 2 3', 40.7378, -73.9968], ['18 St', '1', 40.7410, -73.9979],
    ['23 St', '1', 40.7440, -73.9955], ['23 St', 'C E', 40.7458, -73.9982], ['23 St', 'F M', 40.7429, -73.9928],
    ['28 St', '1', 40.7471, -73.9934], ['34 St–Penn', '1 2 3 A C E', 40.7513, -73.9917],
    /* upper east side */
    ['59 St–Lex', '4 5 6 N R W', 40.7626, -73.9675], ['68 St–Hunter', '6', 40.7682, -73.9640], ['77 St', '6', 40.7736, -73.9600],
    ['86 St', '4 5 6', 40.7794, -73.9559], ['96 St', '6', 40.7852, -73.9510], ['103 St', '6', 40.7906, -73.9474],
    ['110 St', '6', 40.7952, -73.9440], ['72 St', 'Q', 40.7688, -73.9585], ['86 St', 'Q', 40.7779, -73.9519],
    ['96 St', 'Q', 40.7841, -73.9473], ['63 St–Lex', 'F Q', 40.7645, -73.9660],
    /* upper west side */
    ['59 St–Columbus', '1 A B C D', 40.7682, -73.9819], ['66 St–Lincoln', '1', 40.7736, -73.9822], ['72 St', '1 2 3', 40.7787, -73.9820],
    ['79 St', '1', 40.7839, -73.9799], ['86 St', '1', 40.7886, -73.9761], ['96 St', '1 2 3', 40.7937, -73.9722],
    ['103 St', '1', 40.7994, -73.9683], ['110 St–Cathedral', '1', 40.8039, -73.9666], ['72 St', 'B C', 40.7756, -73.9760],
    ['81 St–Museum', 'B C', 40.7813, -73.9722], ['86 St', 'B C', 40.7859, -73.9690], ['96 St', 'B C', 40.7917, -73.9646],
    ['103 St', 'B C', 40.7963, -73.9613], ['110 St–CPN', 'B C', 40.8001, -73.9583],
    /* harlem */
    ['110 St–CPN', '2 3', 40.7990, -73.9520], ['116 St', '2 3', 40.8020, -73.9497], ['125 St', '2 3', 40.8076, -73.9455],
    ['135 St', '2 3', 40.8140, -73.9407], ['116 St', '6', 40.7986, -73.9418], ['125 St', '4 5 6', 40.8045, -73.9375],
    ['116 St', 'B C', 40.8051, -73.9546], ['125 St', 'A B C D', 40.8111, -73.9525], ['135 St', 'B C', 40.8179, -73.9476],
    ['125 St', '1', 40.8151, -73.9585], ['137 St–City College', '1', 40.8220, -73.9536], ['145 St', 'A B C D', 40.8245, -73.9444],
    /* greenpoint */
    ['Greenpoint Av', 'G', 40.7313, -73.9542], ['Nassau Av', 'G', 40.7245, -73.9513],
    /* williamsburg */
    ['Bedford Av', 'L', 40.7172, -73.9567], ['Lorimer St', 'L', 40.7141, -73.9502], ['Metropolitan Av', 'G', 40.7127, -73.9512],
    ['Graham Av', 'L', 40.7146, -73.9440], ['Marcy Av', 'J M Z', 40.7083, -73.9579], ['Hewes St', 'J M', 40.7069, -73.9534],
    ['Broadway', 'G', 40.7061, -73.9503], ['Flushing Av', 'J M', 40.7003, -73.9412],
    /* east williamsburg */
    ['Grand St', 'L', 40.7118, -73.9403], ['Montrose Av', 'L', 40.7074, -73.9397], ['Morgan Av', 'L', 40.7062, -73.9331],
    ['Jefferson St', 'L', 40.7066, -73.9229], ['DeKalb Av', 'L', 40.7037, -73.9181],
  ];

  /* The Staten Island Railway, all 21 stations, from the MTA's own GTFS feed
     (route SI, read 2026-11-27). The island has no subway. */
  var ISLAND_STATIONS = [
    ['St George', 'SI', 40.64375, -74.07364], ['Tompkinsville', 'SI', 40.63695, -74.07483], ['Stapleton', 'SI', 40.62792, -74.07516],
    ['Clifton', 'SI', 40.62132, -74.0714], ['Grasmere', 'SI', 40.60312, -74.08409], ['Old Town', 'SI', 40.59661, -74.08737],
    ['Dongan Hills', 'SI', 40.58885, -74.09609], ['Jefferson Av', 'SI', 40.58359, -74.10334], ['Grant City', 'SI', 40.57896, -74.1097],
    ['New Dorp', 'SI', 40.57348, -74.11721], ['Oakwood Heights', 'SI', 40.56511, -74.12632], ['Bay Terrace', 'SI', 40.5564, -74.13691],
    ['Great Kills', 'SI', 40.55123, -74.1514], ['Eltingville', 'SI', 40.5446, -74.16457], ['Annadale', 'SI', 40.54046, -74.17822],
    ['Huguenot', 'SI', 40.53367, -74.19179], ['Prince\'s Bay', 'SI', 40.52551, -74.20006], ['Pleasant Plains', 'SI', 40.52241, -74.21785],
    ['Richmond Valley', 'SI', 40.51963, -74.22914], ['Arthur Kill', 'SI', 40.51658, -74.2421], ['Tottenville', 'SI', 40.51276, -74.25196],
  ];

  /* Rail in the nine covered New Jersey towns: PATH from the Port Authority's
     GTFS feed, the Hudson-Bergen Light Rail from NJ TRANSIT's own GIS layer
     (both read 2026-11-27). Fort Lee, Edgewater, Guttenberg and West New York
     have no station of their own. Same list the engine vendors. */
  var JERSEY_STATIONS = [
    ['Hoboken', 'PATH', 40.73586, -74.02922], ['Journal Square', 'PATH', 40.73301, -74.06289], ['Newport', 'PATH', 40.72699, -74.03383],
    ['Grove Street', 'PATH', 40.71966, -74.04245], ['Exchange Place', 'PATH', 40.71676, -74.03238], ['Tonnelle Avenue', 'HBLR', 40.78733, -74.03126],
    ['Bergenline Avenue', 'HBLR', 40.7826, -74.0229], ['Port Imperial', 'HBLR', 40.77598, -74.0128], ['Lincoln Harbor', 'HBLR', 40.76141, -74.024],
    ['9th Street-Congress Street', 'HBLR', 40.74889, -74.03851], ['2nd Street', 'HBLR', 40.74175, -74.04281], ['Hoboken Terminal', 'HBLR', 40.73406, -74.0292],
    ['Newport', 'HBLR', 40.72683, -74.03623], ['Harsimus Cove', 'HBLR', 40.72269, -74.03729], ['Harborside', 'HBLR', 40.71892, -74.03411],
    ['Exchange Place', 'HBLR', 40.71603, -74.03409], ['Jersey Avenue', 'HBLR', 40.71499, -74.04848], ['West Side Avenue', 'HBLR', 40.71457, -74.08759],
    ['Marin Boulevard', 'HBLR', 40.71444, -74.04325], ['Essex Street', 'HBLR', 40.71285, -74.03608], ['Martin Luther King Drive', 'HBLR', 40.71211, -74.07734],
    ['Garfield Avenue', 'HBLR', 40.71058, -74.0711], ['Liberty State Park', 'HBLR', 40.71038, -74.05581], ['Richard Street', 'HBLR', 40.69916, -74.07864],
    ['Danforth Avenue', 'HBLR', 40.69237, -74.08727],
  ];

  /* ---------- where a listing is ---------- */

  /* The feed's borough is written by the engine from the listing's own map
     pin, so it can be read here as fact. A New Jersey listing carries borough
     "New Jersey" and its town as the neighborhood. */
  var REGIONS = [
    { id: 'manhattan', label: 'Manhattan' }, { id: 'brooklyn', label: 'Brooklyn' }, { id: 'queens', label: 'Queens' },
    { id: 'bronx', label: 'The Bronx' }, { id: 'staten_island', label: 'Staten Island' }, { id: 'jersey', label: 'Jersey shore' },
  ];
  var JERSEY_TOWNS = ['Jersey City', 'Hoboken', 'Weehawken', 'Union City', 'West New York', 'Guttenberg', 'North Bergen', 'Edgewater', 'Fort Lee'];

  function regionOf(l) {
    var b = String((l && l.borough) || '').trim().toLowerCase();
    if (b === 'manhattan' || b === 'brooklyn' || b === 'queens') return b;
    if (b === 'bronx' || b === 'the bronx') return 'bronx';
    if (b === 'staten island') return 'staten_island';
    if (b === 'new jersey' || b === 'nj') return 'jersey';
    return null;
  }

  function isJersey(l) { return regionOf(l) === 'jersey'; }

  /* ---------- the nearest station ---------- */

  /* A straight line does not see water. Measured that way, a listing beside
     Hoboken Terminal is 2.1 km from Houston St on the 1 train, and a listing
     on Staten Island's east shore can be nearer to Bay Ridge than to any
     station on the island. Nobody walks either one. So the stations a listing
     may be matched to are chosen by the shore it stands on:

       New Jersey      PATH and the Hudson-Bergen Light Rail
       Staten Island   the Staten Island Railway
       everywhere else the subway */
  function stationPool(l) {
    var region = regionOf(l);
    if (region === 'jersey') return JERSEY_STATIONS;
    if (region === 'staten_island') return ISLAND_STATIONS;
    return STATIONS;
  }

  var FALLBACK_REACH_METERS = 3200;
  /* PATH is the train to Manhattan. Within a twenty-minute straight line it
     is named even when a light rail stop is a block closer. */
  var PATH_PREFERRED_METERS = 1600;
  /* Two systems under one roof: Hoboken Terminal, Newport, Exchange Place. */
  var SAME_COMPLEX_METERS = 350;

  function metersBetween(lat, lng, lat2, lng2) {
    var dy = (lat - lat2) * 111320;
    var dx = (lng - lng2) * 111320 * Math.cos(lat * Math.PI / 180);
    return Math.sqrt(dx * dx + dy * dy);
  }

  function nearestIn(lat, lng, pool) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < pool.length; i++) {
      var d = metersBetween(lat, lng, pool[i][2], pool[i][3]);
      if (d < bestD) { bestD = d; best = pool[i]; }
    }
    return { station: best, meters: bestD };
  }

  var transitCache = {};

  function nearestStation(l) {
    /* the engine's GTFS-derived read wins when published — 496 stations
       and true line sets beat this file's fallback tables */
    if (l && l.transit && l.transit.station) {
      return { name: l.transit.station, lines: (l.transit.lines || []).join(' '), meters: null, mins: +l.transit.walk_mins || 1, published: true };
    }
    if (!l || l.latitude == null || l.longitude == null) return null;
    var key = l.listing_uid || (l.latitude + ',' + l.longitude);
    if (transitCache[key] !== undefined) return transitCache[key];
    var lat = +l.latitude, lng = +l.longitude;
    var pool = stationPool(l);
    var pick = nearestIn(lat, lng, pool);
    var lines = pick.station ? pick.station[1] : '';
    if (pool === JERSEY_STATIONS && pick.station) {
      var path = nearestIn(lat, lng, pool.filter(function (s) { return s[1] === 'PATH'; }));
      if (path.station && path.meters <= PATH_PREFERRED_METERS) pick = path;
      var systems = [pick.station[1]];
      pool.forEach(function (s) {
        if (systems.indexOf(s[1]) === -1 && metersBetween(pick.station[2], pick.station[3], s[2], s[3]) <= SAME_COMPLEX_METERS) systems.push(s[1]);
      });
      lines = systems.join(' ');
    }
    var out = pick.station && pick.meters < FALLBACK_REACH_METERS
      ? { name: pick.station[0], lines: lines, meters: Math.round(pick.meters), mins: Math.max(1, Math.round(pick.meters / 80)) }
      : null;
    transitCache[key] = out;
    return out;
  }

  /* PATH, the light rail and the Staten Island Railway are whole systems, not
     lettered subway lines, so they are drawn as a worded tag and never as a
     coloured bullet. */
  var SYSTEM_TAGS = { PATH: 'PATH', HBLR: 'Light Rail', SI: 'SIR' };
  /* The tag is short; the spoken name is whole. */
  var SYSTEM_NAMES = { PATH: 'PATH train', HBLR: 'Hudson-Bergen Light Rail', SI: 'Staten Island Railway' };

  function lineBullets(lines) {
    return String(lines || '').split(/\s+/).filter(Boolean).slice(0, 6).map(function (ln) {
      if (SYSTEM_TAGS[ln]) return '<i class="bul bul--system" role="img" aria-label="' + SYSTEM_NAMES[ln] + '">' + SYSTEM_TAGS[ln] + '</i>';
      return '<i class="bul" style="background:' + (LINE_COLORS[ln] || '#555') + '">' + esc(ln) + '</i>';
    }).join('');
  }

  /* What to call the thing at the end of the walk: "3 min to the subway",
     "6 min to PATH". */
  function stationKind(station) {
    var lines = String((station && station.lines) || '').split(/\s+/);
    if (lines.indexOf('PATH') > -1) return 'PATH';
    if (lines.indexOf('HBLR') > -1) return 'the light rail';
    if (lines.indexOf('SI') > -1) return 'the Staten Island Railway';
    return 'the subway';
  }

  /* The same answer for a row heading and a sentence, read from the station
     when it names its system and from the listing's own shore when it does
     not. A New Jersey or Staten Island home is never told "Subway". */
  function transitRead(l, station) {
    var lines = String((station && station.lines) || '').split(/\s+/);
    if (lines.indexOf('PATH') > -1) return { label: 'PATH', kind: 'PATH' };
    if (lines.indexOf('HBLR') > -1) return { label: 'Light rail', kind: 'the light rail' };
    if (lines.indexOf('SI') > -1) return { label: 'SIR', kind: 'the Staten Island Railway' };
    var region = regionOf(l);
    if (region === 'jersey') return { label: 'Train', kind: 'the train' };
    if (region === 'staten_island') return { label: 'SIR', kind: 'the Staten Island Railway' };
    return { label: 'Subway', kind: 'the subway' };
  }

  /* ---------- listing lenses ---------- */

  /* How big is the landlord, really.

     This used to read `owner_type === 'llc'` as Corporate. In New York
     almost every building is held in an LLC — a family with one walk-up
     holds it as "203 Chrystie St Realty Corp" — so nearly every verified
     listing was labelled Corporate. That broke the count of private
     landlords and made the "no corporations" lens hide exactly the small
     owners this exists to find.

     JustFix's portfolio says what the wrapper cannot: 203 Chrystie is 16
     buildings, 324 E 83 St is 138. Building count is the read; the LLC is
     just paperwork. Without a portfolio the honest answer is that we do not
     know, not that they are a corporation. */
  function ownerRead(l) {
    if (l.broker_name || l.fee_status === 'broker_fee' || l.likely_landlord_type === 'broker') return { label: 'Broker', cls: 'tag--red' };

    var bldgs = +((l.landlord_portfolio || {}).bldgs) || 0;
    if (bldgs > 0) {
      if (bldgs <= 2) return { label: 'Private', cls: 'tag--green' };
      if (bldgs <= 9) return { label: 'Small landlord', cls: 'tag--green' };
      return { label: 'Corporate', cls: 'tag--amber' };
    }

    if (l.by_owner_signal || l.likely_landlord_type === 'independent' || (l.likely_independent_landlord_score || 0) >= 70) return { label: 'Private', cls: 'tag--green' };
    if (l.management_company_signal || l.likely_landlord_type === 'management_company') return { label: 'Corporate', cls: 'tag--amber' };
    return { label: 'Unclear', cls: '' };
  }

  /* "Not a corporation" for counting and filtering. A landlord with four
     buildings is not what anyone means by corporate, and every caller that
     tested label === 'Private' would have dropped them the moment the
     portfolio read arrived. */
  function isSmallOwner(l) {
    var label = ownerRead(l).label;
    return label === 'Private' || label === 'Small landlord';
  }

  /* Numeric confidence only. listing_authenticity_confidence is a WORD
     ("high"/"medium"/"low"), so the old fallback returned NaN — and since
     NaN < 60 is false, a listing with no confidence score at all sailed
     through the full-fit gate that the emailer correctly rejected. Unknown
     confidence must read as unknown, never as good enough. */
  var CONF_WORDS = { high: 80, medium: 60, low: 30, none: 0 };

  function authenticity(l) {
    var v = l.listing_confidence_score;
    if (v != null && isFinite(+v)) return +v;
    var w = l.listing_authenticity_confidence;
    if (typeof w === 'number' && isFinite(w)) return w;
    if (typeof w === 'string' && CONF_WORDS[w.toLowerCase()] != null) return CONF_WORDS[w.toLowerCase()];
    return null;
  }

  function isScam(l) {
    var a = authenticity(l);
    return (l.listing_confidence_band === 'low') || (a != null && a < 45);
  }

  function hasMatchedRecord(l) {
    return l && l.record_evidence_version === 2 && /^(matched|verified)/.test(String((l && l.verification_status) || '').toLowerCase());
  }

  function needsVerify(l) {
    return !isScam(l) && !hasMatchedRecord(l);
  }

  /* An address is exact only when it carries a house number AND a street.
     Craigslist sometimes publishes a numeric fragment such as "2461" beside
     an intentionally offset map pin. Rendering that fragment as a building
     address turns an honest unknown into a false exact location. */
  function exactAddressText(l) {
    var candidates = [l && l.address_normalized, l && l.address_raw];
    for (var i = 0; i < candidates.length; i++) {
      var value = String(candidates[i] || '').replace(/\s+/g, ' ').trim();
      if (!value) continue;
      var street = value.replace(/\s+(?:#|apt\.?|unit|floor|fl|ste\.?)\s*\S+.*$/i, '').trim();
      var parts = street.split(' ');
      var houseNumber = /^\d+(?:-\d+)?[a-z]?$/i.test(parts[0] || '');
      var streetName = parts.slice(1).join(' ');
      var directionOnly = /^(?:n|s|e|w|north|south|east|west)$/i.test(streetName);
      if (parts.length >= 2 && houseNumber && /[a-z]/i.test(streetName) && !directionOnly) return value;
    }
    return null;
  }

  /* GeoSearch candidates are useful provenance, not automatic verification.
     Only a strong, labelled result carrying a real PAD BBL or BIN is eligible
     to be shown for human confirmation. */
  function addressCandidate(feature) {
    var props = feature && feature.properties;
    var pad = props && props.addendum && props.addendum.pad;
    var confidence = props && +props.confidence;
    var label = String((props && props.label) || '').trim();
    var bbl = String((pad && pad.bbl) || '').replace(/\D/g, '');
    var bin = String((pad && pad.bin) || '').replace(/\D/g, '');
    if (bbl.length !== 10) bbl = '';
    if (bin.length !== 7) bin = '';
    if (!label || !isFinite(confidence) || confidence < 0.8 || confidence > 1 || (!bbl && !bin)) return null;
    return {
      label: label,
      confidence: confidence,
      matchType: String(props.match_type || ''),
      bbl: bbl || null,
      bin: bin || null,
    };
  }

  // The engine publishes "ok"; only "healthy" was accepted once, so a fully
  // green pipeline rendered every source red beside a green health pulse.
  function srcCls(status) {
    var s = String(status || '').toLowerCase();
    if (s === 'ok' || s === 'healthy') return 'is-ok';
    if (s === 'partial' || s === 'degraded') return 'is-warn';
    if (s === 'disabled' || s === 'not_scheduled' || s === 'skipped') return 'is-off';
    return 'is-bad';
  }

  function isFresh(l) {
    if (l.change_badge === 'new') return true;
    if (!l.first_seen_at) return false;
    return (Date.now() - new Date(l.first_seen_at).getTime()) < 36 * 3.6e6;
  }

  function stabilized(l) {
    if (l.official_rent_stabilized_list_hit) return { label: 'Stabilized ✓', cls: 'tag--green' };
    var s = String(l.rent_stabilized_signal || '').toLowerCase();
    if (s === 'likely' || s === 'yes') return { label: 'Stab. likely', cls: 'tag--blue' };
    return null;
  }

  function riskCls(v) { v = +v || 0; return v < 40 ? 'risk--lo' : v < 65 ? 'risk--md' : 'risk--hi'; }

  function unitOf(l) {
    // +null is 0, which quietly filed every bedroom-less record as a studio.
    var beds = l.beds == null || l.beds === '' ? null : +l.beds;
    if (String(l.unit_type || '').toLowerCase() === 'studio' || beds === 0) return 'studio';
    if (beds === 1) return '1br';
    return 'other';
  }

  /* ---------- the full-fit gate (mirrors scripts/send_alerts.py) ---------- */

  var FIT = { minScore: 60, minConfidence: 60, maxHpd: 65, maxDob: 65, maxRent: 3000 };

  function isFullFit(l) {
    var rec = String(l.recommendation || '').toLowerCase();
    if (rec !== 'pursue' && rec !== 'pursue cautiously') return false;
    if (isScam(l) || (!isJersey(l) && (!hasMatchedRecord(l) || l.hpd_risk_score == null || l.dob_risk_score == null))) return false;
    if ((+l.overall_score || 0) < FIT.minScore) return false;
    var a = authenticity(l);
    if (a == null || a < FIT.minConfidence) return false;
    if ((+l.hpd_risk_score || 0) >= FIT.maxHpd) return false;
    if ((+l.dob_risk_score || 0) >= FIT.maxDob) return false;
    var r = +l.rent || 0;
    return r > 0 && r <= FIT.maxRent;
  }

  /* Why a listing did NOT clear the gate — the honesty engine behind
     "what didn't make it". First reason wins; order mirrors the gate. */
  function whyPassed(l) {
    if (isScam(l)) return 'low-confidence';
    var rec = String(l.recommendation || '').toLowerCase();
    if (rec === 'skip') return 'ruled out';
    if (rec === 'manual review') return 'needs a closer look';
    if ((+l.rent || 0) > FIT.maxRent) return 'over budget';
    if (!(+l.rent)) return 'no honest price';
    if (!isJersey(l) && (!hasMatchedRecord(l) || l.hpd_risk_score == null || l.dob_risk_score == null)) return 'unverified';
    if ((+l.hpd_risk_score || 0) >= FIT.maxHpd || (+l.dob_risk_score || 0) >= FIT.maxDob) return 'building record';
    if ((authenticity(l) || 0) < FIT.minConfidence) return 'unverified';
    if ((+l.overall_score || 0) < FIT.minScore) return 'scored too low';
    return 'edge case';
  }

  /* ================================================================
     THE STEWARD GRADE — the question that matters most for a decade
     in one apartment: does this owner FIX things? Composed from the
     city's own record of what got fixed and what got ignored: housing
     violations, heat and hot-water complaints, bedbugs, buildings
     litigation, DOB risk. Honest about unknowns: no data ≠ an A.
     ================================================================ */

  /* Every signal names its public source — the grade publishes judgments
     about identifiable owners, so each failure carries its citation and
     the reader can walk to the record themselves. */
  function stewardCite(l, which) {
    var bin = l.bin ? String(l.bin) : null;
    if (which === 'dob') return { src: 'DOB', url: bin ? 'https://a810-bisweb.nyc.gov/bisweb/PropertyProfileOverviewServlet?bin=' + bin : 'https://a810-bisweb.nyc.gov/' };
    if (which === '311') return { src: '311', url: 'https://portal.311.nyc.gov/' };
    return { src: 'HPD', url: 'https://hpdonline.nyc.gov/' };
  }

  function stewardUnknown(why) {
    return { grade: '?', word: 'unproven', score: null, failures: [], strengths: [], known: 0, sources: [], unknownWhy: why };
  }

  function stewardOf(l) {
    /* A grade is a judgment about one identified building, so it needs one.
       When no record matched, the feed still carries numbers: the engine's
       neutral placeholders (HPD 50, DOB 45, zero counts). Read as evidence
       they made every unidentified building a "B, looked after, 72/100 from
       5 city records": 209 of the 228 listings in the 2026-11-26 edition.
       No matched record means no grade. New Jersey has no open violation
       record at all, so its buildings are never graded. */
    if (isJersey(l)) return stewardUnknown('New Jersey publishes no open violation record');
    if (!hasMatchedRecord(l)) return stewardUnknown('no building record matched this listing');

    if ([l.hpd_risk_score, l.serious_open_violations, l.heat_hot_water_complaints_3y, l.bedbug_reports_3y, l.litigation_count_3y, l.dob_risk_score].some(function (v) { return v == null; })) return stewardUnknown('partial records');
    var known = 0;
    var score = 100;
    var failures = [];
    var strengths = [];

    function fail(text, which) { var c = stewardCite(l, which); failures.push({ t: text, src: c.src, url: c.url }); }
    function good(text, which) { var c = stewardCite(l, which); strengths.push({ t: text, src: c.src, url: c.url }); }

    var hpd = l.hpd_risk_score;
    if (hpd != null) {
      known++;
      score -= Math.min(45, (+hpd) * 0.45);
      if (+hpd >= 65) fail('a high risk score in city housing records', 'hpd');
      else if (+hpd < 25) good('a low risk score in city housing records', 'hpd');
    }
    var sv = +l.serious_open_violations || 0;
    if (l.serious_open_violations != null) {
      known++;
      if (sv > 0) { score -= Math.min(20, sv * 7); fail(sv + ' serious violation' + (sv > 1 ? 's' : '') + ' open right now', 'hpd'); }
    }
    var heat = +l.heat_hot_water_complaints_3y || 0;
    if (l.heat_hot_water_complaints_3y != null) {
      known++;
      if (heat >= 3) { score -= Math.min(18, heat * 3); fail(heat + ' heat or hot-water complaints in 3 years', '311'); }
      else if (heat === 0) good('no heat complaints in 3 years', '311');
    }
    var bb = +l.bedbug_reports_3y || 0;
    if (l.bedbug_reports_3y != null) {
      known++;
      if (bb > 0) { score -= Math.min(14, bb * 7); fail(bb + ' bedbug report' + (bb > 1 ? 's' : ''), '311'); }
    }
    var lit = +l.litigation_count_3y || 0;
    if (l.litigation_count_3y != null) {
      known++;
      if (lit > 0) { score -= Math.min(16, lit * 8); fail('taken to housing court ' + lit + '×', 'hpd'); }
    }
    var dob = l.dob_risk_score;
    if (dob != null) {
      known++;
      score -= Math.min(12, (+dob) * 0.12);
      if (+dob >= 65) fail('many building violations on file', 'hpd');
    }

    if (!known) return stewardUnknown('the matched record carries no figures');
    score = Math.max(0, Math.round(score));
    var grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : 'E';
    /* Plain words for the grade. The maths above is unchanged. */
    var word = grade === 'A' ? 'well kept' : grade === 'B' ? 'mostly well kept' : grade === 'C' ? 'mixed record' : grade === 'D' ? 'poor record' : 'bad record';
    var srcs = ['HPD', '311'];
    return { grade: grade, word: word, score: score, failures: failures.slice(0, 3), strengths: strengths.slice(0, 2), known: known, sources: srcs };
  }

  function stewardText(list) { return list.map(function (x) { return x.t; }).join('; '); }

  /* How a grade is said. No grade reads "Not graded" with its reason: never
     a blank, and never something that could pass for a low mark. */
  function gradeRead(stew) {
    if (stew && stew.score != null && stew.grade && stew.grade !== '?') return { graded: true, label: 'Grade ' + stew.grade, note: stew.word };
    return { graded: false, label: 'Not graded', note: (stew && stew.unknownWhy) || 'no building record to grade' };
  }

  /* A risk number means something only on a matched New York building.
     Anywhere else the feed's figure is a placeholder or missing, so it reads
     as no score. Display and sorting only: the gate reads the feed itself. */
  function riskScore(l, key) {
    if (!l || isJersey(l) || !hasMatchedRecord(l)) return null;
    var v = l[key];
    return v == null || v === '' || !isFinite(+v) ? null : +v;
  }

  /* Column sorting: a missing value goes last whichever way the column runs. */
  function compareNilLast(a, b, dir) {
    var an = a == null || a === '' || (typeof a === 'number' && isNaN(a));
    var bn = b == null || b === '' || (typeof b === 'number' && isNaN(b));
    if (an || bn) return an && bn ? 0 : an ? 1 : -1;
    if (typeof a === 'string' || typeof b === 'string') return String(a).localeCompare(String(b)) * dir;
    return ((+a) - (+b)) * dir;
  }

  /* Spatial facts — never invent; parse only what the record states. */
  function spatialLine(l) {
    var bits = [];
    if (l.square_feet) bits.push(Math.round(+l.square_feet) + ' sq ft');
    var unit = String(l.address_normalized || '').match(/(?:apt|unit|#)\s*([0-9]{1,2})[a-z]?\b/i);
    if (unit) {
      var fl = +unit[1];
      if (fl >= 1 && fl <= 30) bits.push('floor ' + fl + (fl >= 4 ? ' — ask about the elevator' : ''));
    }
    return bits.join(' · ');
  }

  /* ---------- the character name (editorial headline) ---------- */

  var ORDINALS = { '1': 'First', '2': 'Second', '3': 'Third', '4': 'Fourth', '5': 'Fifth', '6': 'Sixth', '7': 'Seventh', '8': 'Eighth', '9': 'Ninth', '10': 'Tenth', '11': 'Eleventh', '12': 'Twelfth', '13': 'Thirteenth', '14': 'Fourteenth' };

  function titleCase(s) {
    return String(s || '').replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
  }

  function streetOf(l) {
    var a = String(l.address_normalized || '').toLowerCase();
    if (!a) return null;
    /* "230 e second st apt d" → "East Second Street" */
    a = a.replace(/\b(apt|unit|#|fl|floor|ste)\b.*$/, '').trim();
    a = a.replace(/^\d+(?:-\d+)?[a-z]?\s+/, '');
    a = a.replace(/\be\b/g, 'east').replace(/\bw\b/g, 'west').replace(/\bn\b/g, 'north').replace(/\bs\b/g, 'south');
    a = a.replace(/\bst\b/g, 'street').replace(/\bave?\b/g, 'avenue').replace(/\bblvd\b/g, 'boulevard').replace(/\brd\b/g, 'road').replace(/\bpl\b/g, 'place');
    a = a.replace(/\b(\d+)(st|nd|rd|th)?\b/g, function (m, d) { return ORDINALS[d] || m; });
    a = a.trim();
    /* A bare number ("319") is a fragment, not a street. It is never used as a place name. */
    return a && /[a-z]/.test(a) ? titleCase(a) : null;
  }

  function charName(l) {
    var unit = unitOf(l) === 'studio' ? 'studio' : unitOf(l) === '1br' ? 'one-bedroom' : 'apartment';
    var street = streetOf(l);
    if (street) return 'The ' + unit + ' on ' + street;
    var hood = l.neighborhood ? titleCase(String(l.neighborhood).toLowerCase()) : null;
    if (hood) return 'A ' + hood + ' ' + unit;
    return 'The unnamed ' + unit;
  }

  /* ================================================================
     THE MONEY ENGINE — NY law gives tenants hard numbers.
       · Security deposit: capped at 1 month (HSTPA, 2019)
       · Screening fee: actual cost or $20, whichever is less
       · Broker fee: the person who hires the broker pays (FARE Act,
         in effect since 11 Jun 2025).
     ================================================================ */

  var LAW = {
    depositMaxMonths: 1,
    appFeeMax: 20,
    depositReturnDays: 14,
    /* General Obligations Law 7-108(1-a)(e), and 7-107(6) for stabilized units. */
    depositReturnRule: 'In New York the landlord has 14 days after you move out to return the deposit with an itemized list of anything kept, or loses the right to keep any of it. Rent-controlled apartments and some older stabilized leases follow different rules.',
    fareActFrom: 'June 11, 2025',
    guarantorTypicalPct: 0.9,
    incomeRuleX: 40,
    guarantorRuleX: 80,
  };

  /* New Jersey is a different state with its own numbers. From the state's
     Truth in Renting guide (NJ DCA, updated 4 Aug 2025) and the statutes it
     cites: a deposit of at most one and a half months' rent (N.J.S.A.
     46:8-21.2), returned with its interest within 30 days after the tenancy
     ends (46:8-21.1). The FARE Act is New York City law and stops at the river.
     Since May 1, 2026 an application fee, screening included, is capped at
     $50 (P.L.2025, c.405; N.J.S.A. 46:8-18.1). The cap leaves out one- and
     two-family houses and licensed agents who are not the landlord, and the
     state adjusts it for inflation each January from 2027: re-check
     appFeeMax against the Division of Consumer Affairs' posted figure then. */
  var LAW_JERSEY = {
    depositMaxMonths: 1.5,
    depositReturnDays: 30,
    depositReturnRule: 'In New Jersey the deposit comes back with its interest, less any itemized deductions, within 30 days after the lease ends. If a fire, flood, condemnation or evacuation forced you out, it is due within 5 business days.',
    appFeeMax: 50,
    appFeeFrom: 'May 1, 2026',
  };

  /* What the listing itself says about a broker fee. VERA repeats the
     listing and never assumes the fee away: under the FARE Act a broker who
     represents the landlord or posted the listing cannot charge the tenant,
     so a listed fee is a question, not a verdict. */
  function feeState(l) {
    var s = String((l && l.fee_status) || '').toLowerCase().replace(/[_-]+/g, ' ').trim();
    var jersey = isJersey(l);
    if (s === 'no fee' || s === 'none') return { id: 'none', short: 'listing says no broker fee', row: '$0', rowNote: 'the listing says no fee' };
    if (s === 'fee' || s === 'broker fee') {
      return jersey
        ? { id: 'listed', short: 'broker fee listed: ask how much', row: 'Listed', rowNote: 'New York’s FARE Act stops at the river. Ask who pays the broker, and get it in writing.' }
        : { id: 'listed', short: 'broker fee listed: ask who the broker works for', row: 'Listed', rowNote: 'FARE Act: not yours to pay if the broker works for the landlord or posted the listing' };
    }
    return { id: 'unknown', short: 'broker fee not stated: ask', row: 'Not stated', rowNote: 'ask before you pay anything' };
  }

  function moveInMath(l) {
    var rent = +l.rent || 0;
    var jersey = isJersey(l);
    var deposit = rent * (jersey ? LAW_JERSEY.depositMaxMonths : LAW.depositMaxMonths);
    /* Each state caps what applying can cost: $20 for screening in New York,
       $50 for the whole application in New Jersey. The cap is what is counted. */
    var appFee = rent ? (jersey ? LAW_JERSEY.appFeeMax : LAW.appFeeMax) : 0;
    var vera = rent + deposit;              /* the lawful core; a broker fee is never added in */
    /* 15% of a year's rent, the old New York custom. */
    var brokerWorld = Math.round(rent * 12 * 0.15);
    var fee = feeState(l);
    return {
      fee: fee,
      jersey: jersey,
      rent: rent,
      deposit: deposit,
      appFee: appFee,
      total: vera + appFee,
      brokerWorld: brokerWorld,
      saved: fee.id === 'none' ? brokerWorld : 0,
      annualIncomeNeeded: rent * LAW.incomeRuleX,
      guarantorIncomeNeeded: rent * LAW.guarantorRuleX,
      guarantorCost: Math.round(rent * LAW.guarantorTypicalPct),
    };
  }

  /* ================================================================
     THE VIEWING CHECKLIST — what people wish they'd checked.
     ================================================================ */

  var CHECKS = [
    { id: 'water', group: 'Systems', label: 'Run the shower AND the sink together', why: 'Check whether pressure drops when both taps run. Ask about any problem you notice.' },
    { id: 'hotwater', group: 'Systems', label: 'Time the hot water', why: 'Note how long it takes to warm up. Ask about recent hot-water problems and any repairs.' },
    { id: 'heat', group: 'Systems', label: 'Find the radiator valve', why: 'Ask how heat is controlled and who handles a repair. Do not adjust unfamiliar valves during a viewing.' },
    { id: 'ac', group: 'Systems', label: 'Check for an AC sleeve or window that fits a unit', why: 'Some leases and some windows make a summer unit impossible.' },
    { id: 'outlets', group: 'Systems', label: 'Count outlets in every room', why: 'Check whether the outlets fit your needs. Ask about safe options before relying on extension cords.' },
    { id: 'ceiling', group: 'Damage', label: 'Look up — ceiling stains or fresh paint patches', why: 'Ask what caused any stain or paint patch, when it was repaired, and whether a leak is still active.' },
    { id: 'undersink', group: 'Damage', label: 'Open the cabinet under the sink', why: 'Roach traps, droppings, and water damage all live under there.' },
    { id: 'corners', group: 'Damage', label: 'Check corners and baseboards for gaps', why: 'Gaps are mouse highways. Steel wool is a tell someone already fought this.' },
    { id: 'floor', group: 'Damage', label: 'Set a pen on the floor', why: 'An uneven floor is worth asking about. It does not tell you the cause or whether the building is safe.' },
    { id: 'windowview', group: 'Light + air', label: 'What is actually outside each window', why: 'Check the view, daylight, and ventilation yourself. A listing photo may leave those details out.' },
    { id: 'direction', group: 'Light + air', label: 'Which way do the windows face', why: 'Light changes with the time of day, season, and nearby buildings. Visit at a time that matters to you.' },
    { id: 'windowop', group: 'Light + air', label: 'Open and lock every window', why: 'Painted-shut windows are both a comfort and a fire-safety problem.' },
    { id: 'noise', group: 'Life', label: 'Stand still and listen for 60 seconds', why: 'Bar, bus line, elevated train, upstairs dog — all invisible at 2pm on a Tuesday.' },
    { id: 'cell', group: 'Life', label: 'Check phone bars in the back room', why: 'Test a call where you would work or sleep. Ask which internet providers serve the building.' },
    { id: 'packages', group: 'Life', label: 'Ask where packages land', why: 'Ask where deliveries are left, who can enter, and how missing packages are handled.' },
    { id: 'laundry', group: 'Life', label: 'Laundry in the building? Where is the nearest one?', why: 'A five-block laundromat walk is a real weekly tax.' },
    { id: 'trash', group: 'Life', label: 'Find the trash area and smell it', why: 'You will be walking past it every day.' },
    { id: 'neighbor', group: 'People', label: 'Knock on a neighbor door and ask about the landlord', why: 'Thirty seconds with a neighbor beats any listing description.' },
    { id: 'super', group: 'People', label: 'Ask if there is a super and how fast they answer', why: 'Ask who handles repairs, how to report them, and what happens after hours.' },
    { id: 'unit', group: 'Paper', label: 'Confirm this is THE unit, not "a similar one"', why: 'Bait-and-switch is the oldest move in the book.' },
    { id: 'legal', group: 'Paper', label: 'Is it a legal unit? (basement/cellar especially)', why: 'Check the permitted use with DOB. An illegal conversion may be unsafe and can face a vacate order; get qualified advice about your rights.' },
    { id: 'rider', group: 'Paper', label: 'If it may be stabilized, ask for the rent-stabilization rider', why: 'A stabilized vacancy or renewal lease must include the state rider. Missing it is a reason to verify the unit — not proof that the unit is unregulated.' },
    { id: 'stab', group: 'Paper', label: 'Ask the outgoing tenant for the rent history', why: 'HCR treats rent histories as confidential: it releases them to the legal tenant, owner, or an authorized representative. The history is mailed to the apartment, so an outgoing tenant can share theirs; once you are the legal tenant, request your own.' },
    { id: 'oddrent', group: 'Paper', label: 'Ask how the rent was set', why: 'An exact dollar-and-cent amount does not establish rent regulation. Ask about the unit’s status and check the lease, rider, and available rent history.' },
    { id: 'lease', group: 'Paper', label: 'Read who pays the broker, in writing', why: 'Under New York City’s FARE Act, a broker who represents the landlord or posted the listing cannot bill you a fee. Ask who the broker works for, get the fee terms in writing, and keep them with the lease.' },
  ];

  /* The same walk-through for a New Jersey apartment. The rooms are the same;
     the paperwork is not. DOB, HCR's rent rider and the FARE Act are New York
     law, so the Paper group swaps them for New Jersey's own rules. Every line
     is drawn from the state's Truth in Renting guide (NJ DCA, updated
     4 Aug 2025). The nine covered towns all have rent control ordinances,
     per the state's 2026 rent control survey. */
  var JERSEY_PAPER = [
    { id: 'nj-legal', group: 'Paper', label: 'Is it a legal unit? (basement especially)', why: 'Ask the town’s building department whether this apartment is approved as a home. An illegal conversion may be unsafe; get qualified advice about your rights.' },
    { id: 'nj-register', group: 'Paper', label: 'Ask for the landlord registration statement', why: 'New Jersey landlords must give each tenant a written registration statement naming the owner, the managing agent and an emergency contact, and post it in the building. Owner-occupied two-family homes are exempt.' },
    { id: 'nj-rent', group: 'Paper', label: 'Ask whether the town’s rent control covers it', why: 'Every town VERA covers on this shore has a rent control ordinance, each with its own exemptions. The town’s rent office can tell you whether this unit is covered.' },
    { id: 'nj-deposit', group: 'Paper', label: 'Get the deposit’s bank in writing', why: 'The deposit is capped at one and a half months’ rent. Within 30 days the landlord must tell you in writing which bank holds it, the type of account and the interest rate. Owner-occupied two- and three-family homes can be exempt.' },
    { id: 'nj-flood', group: 'Paper', label: 'Ask whether it floods', why: 'Ask in writing whether the home is in a flood zone and whether it has flooded. New Jersey requires many landlords to disclose a flood zone before you sign.' },
    { id: 'nj-lead', group: 'Paper', label: 'Built before 1978? Ask about lead paint', why: 'New Jersey requires most rentals built before 1978 to be inspected for lead paint hazards or treated for them, and federal law puts a lead disclosure form in the lease. Ask what was done and when.' },
    { id: 'nj-truth', group: 'Paper', label: 'Ask for the Truth in Renting guide', why: 'In most buildings of three or more homes, the landlord must give every tenant the state’s Truth in Renting guide. It sets out your rights in New Jersey.' },
    { id: 'nj-lease', group: 'Paper', label: 'Read who pays the broker, in writing', why: 'New York’s FARE Act does not reach New Jersey. Ask who the broker works for, who pays the fee and how much, and get it in writing before you sign.' },
  ];
  var NEW_YORK_PAPER_IDS = ['legal', 'rider', 'stab', 'oddrent', 'lease'];
  var CHECKS_JERSEY = CHECKS.filter(function (c) { return NEW_YORK_PAPER_IDS.indexOf(c.id) === -1; }).concat(JERSEY_PAPER);

  function checksFor(l) { return isJersey(l) ? CHECKS_JERSEY : CHECKS; }

  function checkGroups(list) {
    var g = [], seen = {};
    (list || CHECKS).forEach(function (c) { if (!seen[c.group]) { seen[c.group] = 1; g.push(c.group); } });
    return g;
  }

  /* ================================================================
     SCAM SCHOOL — the tells, as a deck you can flip.
     ================================================================ */

  var TELLS = [
    { t: 'The price is good but not absurd', d: 'A believable price can still appear in a false listing. Compare similar units, check the listing history, and verify who has authority to rent the apartment.', k: 'price' },
    { t: 'Nobody has proven they own it', d: 'A tour and a polished lease do not prove that someone can rent you the unit. Check the owner in public records and confirm the agent’s authority through a separate, trusted contact.', k: 'who' },
    { t: 'One phone number, thirty listings', d: 'Search the phone number and email for other listings. Conflicting names or details are reasons to check further, not proof of fraud on their own.', k: 'who' },
    { t: 'A lease that looks completely legitimate', d: 'An electronic signature service does not prove ownership of an apartment. Confirm the unit, the person offering it, and their authority before signing or paying.', k: 'paper' },
    { t: '"I am out of the country"', d: 'If the owner is away, ask who can show the exact unit and prove they are allowed to rent it. Verify that person through a separate contact before sending money.', k: 'story' },
    { t: 'Extra money before the tenancy', d: 'In New York, for a standard residential rental, the landlord cannot demand an extra holding, good-faith, reservation, or key fee before or at the beginning of the tenancy. Lawful rent and up to one month of security may still be due under the lease. Get every amount itemized and reject off-the-books extras.', k: 'law' },
    { t: 'Zelle, Venmo, wire, gift cards', d: 'Verify the recipient and rental before sending money. Check the payment service’s recovery rules. Pressure to pay by gift card or another hard-to-recover method is a reason to stop and investigate.', k: 'money' },
    { t: '"You hired me by emailing me"', d: 'New York City’s FARE Act bars making a rental depend on hiring a broker. A broker who posts a listing is presumed to have the landlord’s permission, though that presumption can be challenged. Ask for the fee terms in writing.', k: 'law' },
    { t: 'A cheaper rent with a bigger fee', d: 'Ask for the gross rent, every fee, and who the broker works for in writing. In New York City, a lower advertised rent does not make an otherwise unlawful broker fee lawful: check the terms with DCWP or a qualified adviser.', k: 'law' },
    { t: 'An application fee over $20', d: 'In New York, for a standard residential rental, credit and background checks are limited to the actual cost or $20, whichever is less. A qualifying report from the last 30 days waives that fee. The law has exceptions, including certain co-op ownership applications; check the source for your situation. In New Jersey the whole application, screening included, is capped at $50, except in one- and two-family houses or when a licensed agent who is not the landlord charges it.', k: 'law' },
    { t: 'A tip for the super', d: 'In New York, for a standard residential rental, a required extra payment to receive the keys may violate the fee rules. Ask for every charge in writing and check it against the official guidance.', k: 'law' },
    { t: '"Let us just talk on the phone"', d: 'A phone call can be useful, but ask for the agreed rent, fees, and promises in writing. Save the reply with the listing and lease.', k: 'paper' },
    { t: 'Days on market reset to three', d: 'Compare the address, unit number, photos, and older listings. A new posting date may not show how long the apartment has been offered. Ask about any conflicting details.', k: 'dupe' },
    { t: 'The listing is already rented', d: 'A listing can stay online after a unit is rented. Confirm the exact unit and availability before arranging a viewing or sending an application.', k: 'dupe' },
    { t: 'A virtual doorman is not a doorman', d: 'Ask what each amenity includes. A video entry system differs from an on-site doorman, and a shared courtyard differs from private outdoor space.', k: 'photos' },
    { t: 'Net effective rent', d: 'Net effective rent spreads a discount across the lease term. Check the gross monthly rent, when each payment is due, and whether the discount continues at renewal.', k: 'money' },
  ];

  /* ================================================================
     LEGAL PROTECTION DISCLOSURE — the honest cost of hunting
     owner-direct: the smallest landlords sit outside the three
     protections that matter most. VERA says so out loud.
     ================================================================ */

  function protections(l) {
    /* All three are New York law. They say nothing about an apartment in New Jersey. */
    if (isJersey(l)) return [];
    var units = +l.unit_count || null;
    var stab = !!l.official_rent_stabilized_list_hit || String(l.rent_stabilized_signal || '').toLowerCase() === 'likely';
    var out = [];

    /* Real Property Law 211(3), 214 and 216. Coverage turns on the owner's
       whole portfolio and on the unit, so a small building is unknown, never
       "out", from a listing alone. */
    out.push({
      name: 'Good Cause Eviction',
      gives: 'a right to stay and renew unless the landlord has a legal reason, and a yearly limit on rent increases that a landlord must justify in court to go past',
      state: units != null && units > 10 ? 'likely in' : 'unknown',
      why: units == null
        ? 'Coverage turns on the owner as much as the building. Exempt are landlords whose owners hold ten or fewer units in the state, owner-occupied buildings of ten or fewer units, rent-regulated units, condos and co-ops, buildings first occupied in 2009 or later, and high-rent units. VERA cannot confirm those from this listing.'
        : units <= 10
          ? 'A building this small can fall outside Good Cause, but size alone does not decide it. It is exempt if the owner lives in it, or if everyone behind the owner holds ten or fewer units in the state.'
          : 'This building is too big for the small-landlord and owner-occupied exemptions. It can still fall outside if the unit is rent-regulated, a condo or co-op, in a building first occupied in 2009 or later, or above the high-rent line.',
    });

    /* The Rent Guidelines Board's building lists show only that a building
       has at least one stabilized unit, so a hit is "possible" for this one. */
    out.push({
      name: 'Rent stabilization',
      gives: 'a registered legal rent, a right to renew, and increases set by the Rent Guidelines Board',
      state: stab ? 'possible' : units != null && units < 6 ? 'likely out' : 'unknown',
      why: stab
        ? 'Signals point to a stabilized building. The official lists name buildings with at least one stabilized apartment, not which apartments, so treat this unit as possible, not confirmed. HCR releases rent history only to the legal tenant, owner, or an authorized representative, and mails it to the apartment. Ask the outgoing tenant to share theirs; once you are the legal tenant, request your own. Ask for the required stabilization rider before you sign.'
        : units != null && units < 6
          ? 'Fewer than six units makes ordinary stabilization less likely, not impossible. Newer buildings can be regulated through tax benefits or other programs, so verify the unit before treating it as unregulated.'
          : 'Unit count is unconfirmed, so stabilization cannot be ruled in or out from the listing.',
    });

    /* The city's old carve-out for buildings of five units or fewer is gone.
       The Commission on Human Rights: most rentals are covered "regardless of
       number of units in the property", with exceptions for small
       owner-occupied buildings and units that are not publicly advertised. */
    out.push({
      name: 'Source-of-income protection',
      gives: 'the right not to be turned away for paying with a voucher or other lawful income',
      state: 'likely in',
      why: 'City law covers most rentals whatever the size of the building. The exceptions are small owner-occupied buildings and units that were never publicly advertised.',
    });

    return out;
  }

  /* ================================================================
     VERIFY IT YOURSELF — the public tools, one click away.
     The chain of proof runs deed → registration → entity → portfolio.
     ================================================================ */

  var VERIFY_TOOLS = [
    ['Who Owns What', 'https://whoownswhat.justfix.org/', 'Explore buildings linked through public ownership records. Check the source and matching details before drawing a conclusion.'],
    ['HPD Online', 'https://hpdonline.nyc.gov/', 'Violations by class, complaints, and the registered owner. Class C means immediately hazardous.'],
    ['ACRIS', 'https://a836-acris.nyc.gov/', 'Search recorded deeds and mortgages. Check the property and recording date when identifying an owner.'],
    ['DOB Building Information', 'https://a810-bisweb.nyc.gov/', 'Permits, complaints, and the Certificate of Occupancy that tells you whether the unit is even legal.'],
    ['NY licence check', 'https://appext20.dos.ny.gov/nydos/selSearchType.do', 'Every real broker holds a licence. Search the name before you send anything.'],
    ['311 complaint history', 'https://portal.311.nyc.gov/', 'Review heat and hot-water complaints by date. Ask what was repaired and check later records; past complaints do not predict the next outage.'],
  ];

  /* The Field Manual’s legal claims point back to the primary public record.
     These are not a substitute for legal advice; they are the source a renter
     can check before deciding what to pay or sign. */
  var LAW_SOURCES = [
    ['NYS tenant rights guide', 'https://ag.ny.gov/publications/residential-tenants-rights-guide', 'Security deposits, return deadlines, and the distinction between regulated and non-regulated units.'],
    ['NYS fee and screening rule', 'https://www.nysenate.gov/legislation/laws/RPP/238-A', 'Application, screening, and pre-tenancy payment limits in Real Property Law §238-a.'],
    ['NYC broker-fee rule', 'https://www.nyc.gov/site/dca/about/FAQ-Broker-Fees.page', 'DCWP’s current FARE Act guidance and complaint path.'],
    ['NYC source-of-income protection', 'https://www.nyc.gov/site/cchr/media/source-of-income.page', 'The Commission on Human Rights on who is covered and how to report a refusal.'],
    ['HCR rent-history access', 'https://hcr.ny.gov/most-common-rent-regulation-issues-tenants', 'Who can obtain a rent history and how HCR delivers it.'],
    ['HCR lease rider', 'https://hcr.ny.gov/fact-sheet-2', 'The required rider/addendum for stabilized vacancy and renewal leases.'],
    ['NYC stabilization guide', 'https://www.nyc.gov/pl/main/services/rent-increase-guide', 'Why building age and size are clues, not a complete status determination.'],
  ];

  /* New Jersey has no HPD, DOB, ACRIS or 311. Its chain of proof runs through
     the state licence search, the county deed room, the state's building
     registry and the town's rent office. Every link opened and loaded on
     2026-11-28. */
  var VERIFY_TOOLS_JERSEY = [
    ['NJ licence check', 'https://www-dobi.nj.gov/DOBI_LicSearch/recSearch.jsp', 'Every real estate agent and brokerage in New Jersey holds a state licence. Search the name before you send anything.'],
    ['NJ building registry', 'https://serviceportal.dca.nj.gov/ultra-bhi-home/ultra-bhi-propertysearch/', 'For buildings of three or more homes: the registered owner and managing agent, and the state’s past inspections with their violation counts. No login needed.'],
    ['Truth in Renting', 'https://www.nj.gov/dca/codes/publications/pdf_lti/t_i_r.pdf', 'The state’s own guide to tenant and landlord rights in New Jersey.'],
  ];
  var JERSEY_DEEDS = {
    hudson: ['Hudson County deeds', 'https://acclaim.hcnj.us/AcclaimWeb/', 'Recorded deeds, mortgages and foreclosure filings. The buyer on the latest deed owns the building. Free: accept the conditions, no account needed.'],
    bergen: ['Bergen County deeds', 'https://bclrs.co.bergen.nj.us/landrecords/', 'Recorded deeds, mortgages and foreclosure filings. On a phone, use the BrowserView web search. The newest filings can take weeks to appear.'],
  };
  var JERSEY_TOWN_COUNTY = {
    'jersey city': 'hudson', hoboken: 'hudson', weehawken: 'hudson', 'union city': 'hudson', 'west new york': 'hudson',
    guttenberg: 'hudson', 'north bergen': 'hudson', edgewater: 'bergen', 'fort lee': 'bergen',
  };
  var RENT_OFFICE_NOTE = 'The town’s rent control office can tell you whether this unit is covered. Exemptions apply.';
  var JERSEY_TOWN_TOOLS = {
    'jersey city': [
      ['Jersey City rent control map', 'https://rentcontrol.jcnj.org/', 'Type the address to see whether the city lists the building as rent controlled. The list is preliminary: a building missing from it is not necessarily exempt.'],
      ['Jersey City code cases', 'https://jerseycitynj-energovpub.tylerhost.net/apps/selfservice', 'The city’s permit portal. Open Public Search, choose Code Case and search the address for violation cases and inspections.'],
      ['Jersey City rent office', 'https://www.jerseycitynj.gov/cityhall/housinganddevelopment/housingpreservation/landlordtenantrelations', RENT_OFFICE_NOTE],
    ],
    hoboken: [['Hoboken rent office', 'https://www.hobokennj.gov/departments/rent-leveling-and-stabilization-office', 'The town’s rent control office can tell you whether this unit is covered, and can calculate a unit’s legal rent.']],
    'union city': [['Union City rent office', 'https://www.ucnj.com/Page/rent-control', RENT_OFFICE_NOTE]],
    'west new york': [['West New York rent office', 'https://www.westnewyorknj.org/departments/rent-control/', RENT_OFFICE_NOTE]],
    'north bergen': [['North Bergen rent office', 'https://www.northbergen.org/departments/rent-control', RENT_OFFICE_NOTE]],
    guttenberg: [['Guttenberg rent board', 'https://www.guttenbergnj.org/departments/rent-control-board', RENT_OFFICE_NOTE]],
    'fort lee': [['Fort Lee rent board', 'https://www.fortleenj.org/315/Rent-Leveling-Board', RENT_OFFICE_NOTE]],
    edgewater: [['Edgewater rent board', 'https://www.edgewaternj.org/243/Rent-Leveling-Board', RENT_OFFICE_NOTE]],
  };
  var LAW_SOURCES_JERSEY = [
    ['NJ landlord-tenant information', 'https://www.nj.gov/dca/home/landlord-tenant.shtml', 'The state’s tenant-rights page: the Truth in Renting guide, the rent control survey, flood notice rules and legal aid.'],
    ['Truth in Renting', 'https://www.nj.gov/dca/codes/publications/pdf_lti/t_i_r.pdf', 'Deposits, registration statements, rent increases, repairs and eviction, in the state’s own words.'],
    ['NJ application fee cap', 'https://pub.njleg.gov/Bills/2024/PL25/405_.HTM', 'The 2026 law that caps an application fee at $50, screening included, with its exceptions for one- and two-family houses and for licensed agents who are not the landlord.'],
    ['NJ eviction guide', 'https://evictionguide.dca.nj.gov/en', 'The state’s guide to how an eviction works and where to find help.'],
  ];

  function jerseyTown(l) {
    var hood = String((l && l.neighborhood) || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(JERSEY_TOWN_COUNTY, hood) ? hood : null;
  }

  /* The deed room and rent office for the listing's own town come first,
     then the statewide tools. */
  function verifyToolsFor(l) {
    if (!isJersey(l)) return VERIFY_TOOLS;
    var town = jerseyTown(l);
    var local = town ? [JERSEY_DEEDS[JERSEY_TOWN_COUNTY[town]]].concat(JERSEY_TOWN_TOOLS[town] || []) : [JERSEY_DEEDS.hudson, JERSEY_DEEDS.bergen];
    return local.concat(VERIFY_TOOLS_JERSEY);
  }

  function lawSourcesFor(l) { return isJersey(l) ? LAW_SOURCES_JERSEY : LAW_SOURCES; }

  /* What happens to the deposit at the end, under the listing's own state's law. */
  function depositReturnRule(l) { return (isJersey(l) ? LAW_JERSEY : LAW).depositReturnRule; }

  /* ================================================================
     MORE ON THE RECORD — seven further city records about a matched
     New York City building. A row appears only when the feed carries
     that record: a missing record is unknown, never a clean result.
     These rows are evidence to read. They move no grade and no score.
     ================================================================ */

  /* What to do next. The engine writes this line for a listing it likes. A
     listing behind the scam wall, or one whose building is unconfirmed, gets a
     careful line instead: VERA never tells a renter to call about a post it
     has just flagged. */
  function nextMove(l) {
    if (!l) return null;
    if (isScam(l)) return 'Do not send money or documents. This post carries scam signals. Confirm who owns the building and who may rent it before anything else.';
    if (needsVerify(l)) return 'Confirm the building first. Get the exact address, then check it against the public record before you call.';
    return l.next_move ? String(l.next_move) : null;
  }

  /* A date stamp said the way a person says it: "2026-08-17" reads "Aug 17, 2026". */
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function readableDay(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    return m && MONTH_NAMES[+m[2] - 1] ? MONTH_NAMES[+m[2] - 1].slice(0, 3) + ' ' + (+m[3]) + ', ' + m[1] : String(v || '');
  }

  function moreRecords(l) {
    if (!l || isJersey(l) || !hasMatchedRecord(l)) return [];
    var rows = [];
    function has(key) { return l[key] != null && l[key] !== ''; }
    function add(label, value, tone, note) { rows.push({ label: label, value: value, tone: tone, note: note }); }
    function open(n) { return +n === 0 ? 'None open' : String(+n); }
    /* The city's own date stamps, said the way a person says them. */
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    function day(v) {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
      return m && MONTHS[+m[2] - 1] ? MONTHS[+m[2] - 1].slice(0, 3) + ' ' + (+m[3]) + ', ' + m[1] : String(v || '');
    }
    function month(v) {
      var m = /^(\d{4})-(\d{2})/.exec(String(v || ''));
      return m && MONTHS[+m[2] - 1] ? MONTHS[+m[2] - 1] + ' ' + m[1] : String(v || '');
    }
    if (has('evictions_3y')) {
      var ev = +l.evictions_3y;
      add('Evictions carried out, 3 years', ev === 0 ? 'None on record' : String(ev), ev >= 3 ? 'bad' : ev > 0 ? 'warn' : 'good', 'City marshals');
    }
    if (has('bedbug_filing_infested_units')) {
      var bb = +l.bedbug_filing_infested_units;
      add('Bedbugs, owner’s last filing', bb === 0 ? 'None reported' : bb + (bb === 1 ? ' home' : ' homes') + ' with bedbugs', bb === 0 ? 'good' : 'warn',
        'HPD bedbug report' + (has('bedbug_filing_date') ? ' · filed ' + day(l.bedbug_filing_date) : ''));
    }
    if (has('rodent_inspection_result')) {
      var rr = String(l.rodent_inspection_result);
      var passed = rr.toLowerCase() === 'passed';
      /* The city's result codes in plain words. An unfamiliar code is shown as the city wrote it. */
      var rats = /rat activity/i.test(rr);
      add('Rat inspection, latest', passed ? 'Passed' : rats ? 'Rat activity found' : /^failed for other/i.test(rr) ? 'Failed, no rats found' : rr,
        rats ? 'bad' : passed ? 'good' : 'warn',
        'Health Department' + (has('rodent_inspection_date') ? ' · ' + day(l.rodent_inspection_date) : ''));
    }
    if (has('elevator_violations_open')) add('Elevator violations, open', open(l.elevator_violations_open), +l.elevator_violations_open === 0 ? 'good' : 'warn', 'Buildings Department');
    if (has('boiler_violations_open')) add('Boiler violations, open', open(l.boiler_violations_open), +l.boiler_violations_open === 0 ? 'good' : 'warn', 'Buildings Department. Many are for a late yearly inspection filing.');
    if (has('lead_violations_open')) add('Lead paint violations, open', open(l.lead_violations_open), +l.lead_violations_open === 0 ? 'good' : 'bad', 'HPD');
    if (has('tax_lien_list_month')) {
      add('Tax lien sale list', 'Listed ' + month(l.tax_lien_list_month), 'warn',
        (l.tax_lien_list_cycle || 'Lien sale list') + (l.tax_lien_water_only === true ? ' · water debt only' : '') + '. Being listed means unpaid city charges at that time. Many owners pay before the sale.');
    }
    if (has('aep_status')) {
      var aepNow = /active/i.test(String(l.aep_status));
      add('City’s most distressed list', aepNow ? 'On it now' : /discharg/i.test(String(l.aep_status)) ? 'Was on it, now released' : String(l.aep_status), aepNow ? 'bad' : 'warn',
        'HPD’s Alternative Enforcement Program' + (has('aep_since') ? ' · selected ' + day(l.aep_since) : ''));
    }
    if (l.conh_listed === true) add('No-harassment certification list', 'Listed', 'warn', 'HPD requires this owner to prove no tenant harassment before certain construction permits.');
    return rows;
  }

  /* Market context — published figures, cited so they can be checked. */
  var MARKET = {
    asOf: 'June 2026',
    manhattanMedian: 5295,
    brooklynMedian: 4350,
    cityMedianAsk: 4199,
    manhattanDom: 36,
    brooklynDom: 37,
    vacancy: 1.4,
    perDay: 1100,
    seasonalGap: 1.4,
    leadDays: 45,
  };

  /* ================================================================
     BUILDING PORTRAITS — deterministic facade, the floor under every
     listing image. Same listing, same portrait, forever.
     ================================================================ */

  var BRICK = [
    ['#7d4436', '#8d5140'], ['#6b5445', '#7c6352'], ['#8a5a43', '#9a6a51'],
    ['#5f5a52', '#6e6960'], ['#a06a4e', '#b07a5c'], ['#6a4a52', '#7a5860'],
  ];

  function hashOf(s) {
    var h = 2166136261;
    for (var i = 0; i < String(s).length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* The sky follows the sweep: a feed built at 02:00 renders the city at
     night; a noon rebuild would render it in daylight. hour is optional —
     omitted, the classic dusk holds, and determinism per (uid, hour) is a
     tested guarantee (archive snapshots depend on it). */
  var SKIES = {
    night: { top: '#0b1016', bot: '#141826', litBoost: 0.14 },
    dawn: { top: '#1a2030', bot: '#3a2c33', litBoost: -0.08 },
    day: { top: '#26303e', bot: '#313b4c', litBoost: -0.38 },
    dusk: { top: '#141b22', bot: '#1d2129', litBoost: 0 },
  };

  function skyOf(hour) {
    if (hour == null || isNaN(+hour)) return 'dusk';
    var hr = ((+hour % 24) + 24) % 24;
    if (hr >= 22 || hr < 5) return 'night';
    if (hr < 8) return 'dawn';
    if (hr < 17) return 'day';
    return 'dusk';
  }

  function portrait(l, w, h, hour) {
    var seed = hashOf(l.listing_uid || l.title || 'x');
    var s = seed;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }

    var sky = SKIES[skyOf(hour)];
    var pal = BRICK[seed % BRICK.length];
    var floors = 4 + Math.floor(rnd() * 4);
    var bays = 3 + Math.floor(rnd() * 2);
    var preWar = rnd() > 0.42;
    var risk = +l.hpd_risk_score || 0;
    var lit = (isScam(l) ? 0.12 : needsVerify(l) ? 0.4 : 0.62) + sky.litBoost;
    if (lit < 0.04) lit = 0.04;

    var bw = w * 0.74, bx = (w - bw) / 2;
    var by = h * 0.12, bh = h - by - h * 0.1;
    var fh = bh / floors;
    var g = '';

    g += '<defs><linearGradient id="sky' + seed + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + sky.top + '"/><stop offset="1" stop-color="' + sky.bot + '"/></linearGradient></defs>';
    g += '<rect width="' + w + '" height="' + h + '" fill="url(#sky' + seed + ')"/>';

    /* a neighbour on each side, cropped — the block, not a lonely box */
    g += '<rect x="0" y="' + (by + fh * 0.6) + '" width="' + (bx - 3) + '" height="' + (h - by - fh * 0.6) + '" fill="#191d22"/>';
    g += '<rect x="' + (bx + bw + 3) + '" y="' + (by + fh * 0.9) + '" width="' + (w - bx - bw - 3) + '" height="' + (h - by - fh * 0.9) + '" fill="#171b20"/>';

    g += '<rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" fill="' + pal[0] + '"/>';
    g += '<rect x="' + bx + '" y="' + by + '" width="' + (bw * 0.5) + '" height="' + bh + '" fill="' + pal[1] + '" opacity="0.45"/>';
    g += '<rect x="' + (bx - 4) + '" y="' + (by - 6) + '" width="' + (bw + 8) + '" height="8" rx="2" fill="' + pal[1] + '"/>';

    var mw = bw / (bays + 1) * 0.52, mh = fh * 0.46;
    for (var r = 0; r < floors; r++) {
      for (var c = 0; c < bays; c++) {
        var wx = bx + bw * ((c + 1) / (bays + 1)) - mw / 2;
        var wy = by + fh * r + fh * 0.28;
        var on = rnd() < lit && r > 0;
        var flick = on && rnd() > 0.86;
        g += '<rect' + (flick ? ' class="pwin"' : '') + ' x="' + wx.toFixed(1) + '" y="' + wy.toFixed(1) + '" width="' + mw.toFixed(1) + '" height="' + mh.toFixed(1) + '" rx="1.5" fill="' + (on ? '#ffcf7a' : '#20242b') + '"' + (on ? ' opacity="' + (0.55 + rnd() * 0.45).toFixed(2) + '"' : '') + '/>';
        if (on && rnd() > 0.72) {
          g += '<rect x="' + (wx + mw * 0.18).toFixed(1) + '" y="' + (wy + mh * 0.3).toFixed(1) + '" width="' + (mw * 0.3).toFixed(1) + '" height="' + (mh * 0.7).toFixed(1) + '" fill="#8a5a2a" opacity="0.55"/>';
        }
      }
    }

    if (preWar) {
      var fx = bx + bw * 0.5;
      for (var r2 = 1; r2 < floors; r2++) {
        var ly = by + fh * r2 + fh * 0.12;
        g += '<rect x="' + (fx - mw * 0.95) + '" y="' + ly + '" width="' + (mw * 1.9) + '" height="2.5" fill="#2f3a33"/>';
        g += '<path d="M' + (fx - mw * 0.8) + ' ' + ly + ' L' + (fx + mw * 0.8) + ' ' + (ly + fh * 0.7) + '" stroke="#2f3a33" stroke-width="1.6" fill="none" opacity="0.8"/>';
      }
    }

    var dw = bw * 0.17, dx = bx + bw * 0.5 - dw / 2, dy = by + bh - fh * 0.62;
    g += '<rect x="' + dx + '" y="' + dy + '" width="' + dw + '" height="' + (fh * 0.62) + '" rx="2" fill="#241c18"/>';
    g += '<rect x="' + (dx + dw * 0.15) + '" y="' + (dy + fh * 0.1) + '" width="' + (dw * 0.7) + '" height="' + (fh * 0.28) + '" fill="#ffcf7a" opacity="0.5"/>';
    g += '<rect x="0" y="' + (by + bh) + '" width="' + w + '" height="' + (h - by - bh) + '" fill="#101418"/>';
    g += '<rect x="0" y="' + (by + bh) + '" width="' + w + '" height="2" fill="#262b25"/>';

    if (risk >= 65) g += '<rect width="' + w + '" height="' + h + '" fill="#e06a70" opacity="0.09"/>';
    else if (risk >= 45) g += '<rect width="' + w + '" height="' + h + '" fill="#e3b567" opacity="0.05"/>';

    return '<svg class="port" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Illustrated building portrait, drawn from this listing\'s record — not a photograph">' + g + '</svg>';
  }

  /* ---------- the hunt-zone map projection ---------- */

  var B = { s: 40.688, n: 40.834, w: -74.028, e: -73.893 };
  var VW = 1000, VH = 1470;

  function px(lng) { return (lng - B.w) / (B.e - B.w) * VW; }
  function py(lat) { return (B.n - lat) / (B.n - B.s) * VH; }
  function pt(lat, lng) { return px(lng).toFixed(1) + ',' + py(lat).toFixed(1); }

  var HUDSON = [[40.7020, -74.0175], [40.7100, -74.0155], [40.7250, -74.0125], [40.7400, -74.0105],
    [40.7550, -74.0080], [40.7700, -73.9985], [40.7850, -73.9860], [40.8000, -73.9730],
    [40.8150, -73.9620], [40.8340, -73.9530]];

  var EASTRIVER = [[40.7020, -74.0140], [40.7070, -74.0010], [40.7110, -73.9760], [40.7190, -73.9720],
    [40.7280, -73.9700], [40.7370, -73.9680], [40.7460, -73.9660], [40.7550, -73.9585],
    [40.7650, -73.9430], [40.7760, -73.9375], [40.7880, -73.9310], [40.8000, -73.9250],
    [40.8150, -73.9330], [40.8340, -73.9340]];

  var CENTRAL_PARK = [[40.7681, -73.9819], [40.7644, -73.9732], [40.7969, -73.9496], [40.8005, -73.9580]];

  var HOOD_PINS = [
    ['Harlem', 40.8116, -73.9465], ['Upper West Side', 40.7870, -73.9754], ['Upper East Side', 40.7736, -73.9566],
    ['Chelsea', 40.7465, -74.0014], ['Gramercy', 40.7368, -73.9845], ['West Village', 40.7358, -74.0036],
    ['East Village', 40.7265, -73.9815], ['Soho', 40.7233, -74.0030], ['Lower East Side', 40.7150, -73.9843],
    ['FiDi', 40.7075, -74.0100], ['Greenpoint', 40.7304, -73.9540], ['Williamsburg', 40.7143, -73.9520],
    ['E Williamsburg', 40.7095, -73.9330],
  ];

  /* VERA iconography: one Phosphor Light sprite, referenced by name. Icons are
     paint, never the label; every caller still prints the words. */
  var ICON_SPRITE = '/vera/assets/icons/vera-icons.svg';
  function icon(name, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false">' +
      '<use href="' + ICON_SPRITE + '#i-' + esc(name) + '"/></svg>';
  }

  /* A real street snapshot placeholder. The app renders the image only when
     it nears the viewport; an approximate pin gets a wider view and an area
     ring instead of a precise marker. */
  function streetSnap(l, w, h, approximate) {
    var lat = +(l && l.latitude), lng = +(l && l.longitude);
    if (!isFinite(lat) || !isFinite(lng) || !lat || !lng || Math.abs(lat) > 90 || Math.abs(lng) > 180) return '';
    return '<span class="snap' + (approximate ? ' snap--approx' : '') + '" data-snap data-snap-lng="' + lng + '" data-snap-lat="' + lat +
      '" data-snap-w="' + w + '" data-snap-h="' + h + '" data-snap-zoom="' + (approximate ? 14.2 : 15.4) + '" style="aspect-ratio:' + w + ' / ' + h + '">' +
      '<img class="snap__img" alt="" width="' + w + '" height="' + h + '" decoding="async" hidden>' +
      '<span class="snap__pin" aria-hidden="true"></span>' +
      '</span>';
  }

  function poly(points) { return points.map(function (p) { return pt(p[0], p[1]); }).join(' '); }

  window.__VERAC = {
    esc: esc, icon: icon, streetSnap: streetSnap, money: money, num: num, median: median, timeago: timeago, trustedURL: trustedURL, sharpPhoto: sharpPhoto, plainPhoto: plainPhoto, openViolationNote: openViolationNote, verdictWord: verdictWord,
    BRACKETS: BRACKETS, bracketOf: bracketOf, AREAS: AREAS, areaOf: areaOf,
    LINE_COLORS: LINE_COLORS, STATIONS: STATIONS, ISLAND_STATIONS: ISLAND_STATIONS, JERSEY_STATIONS: JERSEY_STATIONS,
    STATION_REACH: { fallbackMeters: FALLBACK_REACH_METERS, pathPreferredMeters: PATH_PREFERRED_METERS, sameComplexMeters: SAME_COMPLEX_METERS },
    stationPool: stationPool, nearestStation: nearestStation, lineBullets: lineBullets, stationKind: stationKind,
    SYSTEM_TAGS: SYSTEM_TAGS, transitRead: transitRead, gradeRead: gradeRead, riskScore: riskScore, compareNilLast: compareNilLast,
    REGIONS: REGIONS, JERSEY_TOWNS: JERSEY_TOWNS, regionOf: regionOf, isJersey: isJersey,
    ownerRead: ownerRead, isSmallOwner: isSmallOwner, authenticity: authenticity, isScam: isScam,
    hasMatchedRecord: hasMatchedRecord, needsVerify: needsVerify, exactAddressText: exactAddressText, addressCandidate: addressCandidate,
    srcCls: srcCls, isFresh: isFresh, stabilized: stabilized, riskCls: riskCls, unitOf: unitOf,
    FIT: FIT, isFullFit: isFullFit, whyPassed: whyPassed, charName: charName, streetOf: streetOf, titleCase: titleCase,
    stewardOf: stewardOf, stewardText: stewardText, spatialLine: spatialLine,
    LAW: LAW, LAW_JERSEY: LAW_JERSEY, moveInMath: moveInMath, feeState: feeState, CHECKS: CHECKS, checkGroups: checkGroups, TELLS: TELLS,
    CHECKS_JERSEY: CHECKS_JERSEY, checksFor: checksFor,
    protections: protections, VERIFY_TOOLS: VERIFY_TOOLS, LAW_SOURCES: LAW_SOURCES, MARKET: MARKET,
    VERIFY_TOOLS_JERSEY: VERIFY_TOOLS_JERSEY, JERSEY_DEEDS: JERSEY_DEEDS, JERSEY_TOWN_COUNTY: JERSEY_TOWN_COUNTY,
    JERSEY_TOWN_TOOLS: JERSEY_TOWN_TOOLS, LAW_SOURCES_JERSEY: LAW_SOURCES_JERSEY,
    jerseyTown: jerseyTown, verifyToolsFor: verifyToolsFor, lawSourcesFor: lawSourcesFor, depositReturnRule: depositReturnRule, moreRecords: moreRecords, nextMove: nextMove, readableDay: readableDay,
    portrait: portrait, hashOf: hashOf, skyOf: skyOf,
    MAP: { B: B, VW: VW, VH: VH, px: px, py: py, pt: pt, poly: poly, HUDSON: HUDSON, EASTRIVER: EASTRIVER, CENTRAL_PARK: CENTRAL_PARK, HOOD_PINS: HOOD_PINS },
  };
})();
