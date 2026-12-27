// Circuit notes in our own words, plus each circuit's poster colours: [field, line].
// `since` = first year of a world championship Grand Prix at the venue.
export const FACTS = {
  sakhir: { since: 2004, note: 'Long straights joined by heavy stops in open desert. Sand on the line costs grip early on.', tip: 'Brake straight, then turn. The exit of 10 decides the lap.', c: ['#8f4210', '#ffd9a0'] },
  jeddah: { since: 2021, note: 'A flat-out street circuit beside the Red Sea, with walls a car width away for most of the lap.', tip: 'Look two corners ahead. Small inputs carry the speed.', c: ['#3d2a78', '#8fe8d8'] },
  melbourne: { since: 1996, note: 'Park roads around a lake, open to traffic the rest of the year, so grip builds all weekend.', tip: 'The fast left and right at 9 and 10 is one move. Commit once.', c: ['#17603a', '#ffe08a'] },
  suzuka: { since: 1987, note: 'The only figure of eight on the calendar. The first sector never lets you settle.', tip: 'In the Esses, lift early once rather than late five times.', c: ['#8a1f4a', '#ffd2dc'] },
  shanghai: { since: 2004, note: 'Opens with a corner that keeps tightening and ends with one of the longest straights of the year.', tip: 'Be patient at 1 and 2. The inside line pays at the end, not the start.', c: ['#9a3412', '#ffe3c2'] },
  miami: { since: 2022, note: 'Laid out around a football stadium: fast sweeps, then a tight, slow middle.', tip: 'Ride only the edge of the kerbs in the 14 and 15 chicane.', c: ['#0f6a80', '#ffb3c4'] },
  montreal: { since: 1978, note: 'An island in the river. Straights, chicanes and a famous wall waiting at the last exit.', tip: 'Brakes run hot. Leave a margin at the final chicane.', c: ['#12507a', '#ffd88a'] },
  monaco: { since: 1950, note: 'Harbour streets, the slowest lap and the tightest corner in the championship.', tip: 'Qualifying is the race. Turn in slow, touch nothing.', c: ['#9c3a34', '#fff0d6'] },
  portimao: { since: 2020, note: 'A roller coaster in the Algarve hills with blind crests and a plunge to the final turn.', tip: 'Aim for where the road will be. You cannot see most apexes.', c: ['#7a5a08', '#f7ecc0'] },
  silverstone: { since: 1950, note: 'A wartime airfield that hosted the first championship round. Fast, wide and windy.', tip: 'Through Maggotts and Becketts, set up for the last bend first.', c: ['#1f4f34', '#d9f0c8'] },
  spielberg: { since: 1970, note: 'A short lap on a hillside: steep climbs, big stops, then a fast downhill run home.', tip: 'Track limits bite at the last two corners. Turn in a touch later.', c: ['#6a2f14', '#ffd3a8'] },
  spa: { since: 1950, note: 'The longest lap of the year, through the Ardennes forest, where it can rain on one half only.', tip: 'Take Eau Rouge as one line, not two corners.', c: ['#16452f', '#ffc2cf'] },
  hungaroring: { since: 1986, note: 'A twisting bowl near Budapest with hardly a straight. Dusty off line.', tip: 'Find a rhythm. One late apex sets up the next three corners.', c: ['#5f6410', '#f4f3c4'] },
  monza: { since: 1950, note: 'The royal park north of Milan. Lowest wings, highest speeds, biggest stops.', tip: 'Brake at the boards, in a straight line, and use every kerb on exit.', c: ['#1c5c44', '#ffe2a6'] },
  madrid: { since: 2026, note: 'New around the Madrid fairgrounds: half street, half purpose built, with a long banked turn.', tip: 'Trust the banking and stay on the power.', c: ['#a0391f', '#ffe0b8'] },
  baku: { since: 2016, note: 'Past medieval city walls at walking pace, then flat out along the Caspian for over two kilometres.', tip: 'Save energy for the last straight. The tow is huge.', c: ['#234a86', '#ffd6a6'] },
  istanbul: { since: 2005, note: 'Anticlockwise over rolling ground, best known for one long left with several apexes.', tip: 'Turn 8 is hard on the front right tyre. Be smooth.', c: ['#7b2d5e', '#ffdca8'] },
  singapore: { since: 2008, note: 'Night racing between the towers. Hot, humid, bumpy and long.', tip: 'Short throttle out of each corner protects the rear tyres.', c: ['#2c2470', '#ffb0c2'] },
  austin: { since: 2012, note: 'A steep climb to a blind first corner, then sweeps, a stadium and a long straight.', tip: 'Turn 1 is wide. Brake late, apex late.', c: ['#87391a', '#d6ecff'] },
  mexico: { since: 1963, note: 'Over two kilometres above sea level. The thin air means less drag, less grip and hot brakes.', tip: 'Brake earlier than it looks. The wings are doing less.', c: ['#1b6b58', '#ffc6d2'] },
  interlagos: { since: 1973, note: 'A short, anticlockwise lap folded into a hillside, with weather to match.', tip: 'The exit of the last slow left feeds the long climb home.', c: ['#256029', '#ffe886'] },
  lasvegas: { since: 2023, note: 'Late at night, cold tarmac, and nearly two kilometres flat out down the Strip.', tip: 'Tyres go cold on the straights. Expect a long stop at 14.', c: ['#4a1f66', '#ffd37a'] },
  lusail: { since: 2021, note: 'Built for motorcycles: wide, floodlit and nearly all fast, flowing corners.', tip: 'Stay inside the lines in 12 to 14. It is one long right.', c: ['#6b1f3e', '#ffd9b0'] },
  yasmarina: { since: 2009, note: 'The finale, starting at sunset and ending under lights beside the marina.', tip: 'The chances are at 6 and 9, at the end of the two straights.', c: ['#0d5a6b', '#ffd49a'] },
};
// Short place names for headlines and small tiles.
export const PLACE = { sakhir: 'Bahrain', jeddah: 'Saudi Arabia', melbourne: 'Australia', suzuka: 'Japan', shanghai: 'China', miami: 'Miami', montreal: 'Canada', monaco: 'Monaco', portimao: 'Portugal', silverstone: 'Britain', spielberg: 'Austria', spa: 'Belgium', hungaroring: 'Hungary', monza: 'Italy', madrid: 'Spain', baku: 'Azerbaijan', istanbul: 'Turkey', singapore: 'Singapore', austin: 'United States', mexico: 'Mexico City', interlagos: 'São Paulo', lasvegas: 'Las Vegas', lusail: 'Qatar', yasmarina: 'Abu Dhabi' };
export const poster = id => (FACTS[id] || { c: ['#06403a', '#ff9db0'] }).c;
