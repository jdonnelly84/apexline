// All teams, drivers and liveries are fictional and original to Apexline.
// pace: 0..1 car performance. drivers: skill 0..1, aggression 0..1.
export const TEAMS = [
 {id:'helion',name:'Helion Works',short:'HEL',primary:'#f2a900',secondary:'#1b1230',accent:'#ffffff',pattern:'sunburst',pace:1.00,tier:4,drivers:[{name:'Ilmar Voss',code:'VOS',num:8,skill:.98,aggression:.6},{name:'Tomasz Reyl',code:'REY',num:19,skill:.93,aggression:.5}]},
 {id:'norrsken',name:'Norrsken Racing',short:'NOR',primary:'#0fd3a6',secondary:'#0a2239',accent:'#c8fff2',pattern:'aurora',pace:.98,tier:4,drivers:[{name:'Edda Lindqvist',code:'LIN',num:27,skill:.97,aggression:.7},{name:'Mateo Arrizaga',code:'ARR',num:52,skill:.92,aggression:.6}]},
 {id:'kestrel',name:'Kestrel Grand Prix',short:'KES',primary:'#7a1f3d',secondary:'#e9dcc3',accent:'#e0a458',pattern:'feather',pace:.96,tier:4,drivers:[{name:'Rafe Colloway',code:'COL',num:15,skill:.95,aggression:.8},{name:'Jun Hasekawa',code:'HAS',num:38,skill:.91,aggression:.4}]},
 {id:'cobaltine',name:'Cobaltine',short:'COB',primary:'#2743ff',secondary:'#f4f6ff',accent:'#ff5d3b',pattern:'split',pace:.93,tier:3,drivers:[{name:'Noor El Amrani',code:'ELA',num:71,skill:.93,aggression:.6},{name:'Piet Vandersloot',code:'VSL',num:46,skill:.88,aggression:.5}]},
 {id:'tamarind',name:'Tamarind Motorsport',short:'TAM',primary:'#d9480f',secondary:'#2b2118',accent:'#ffd8a8',pattern:'chevron',pace:.91,tier:3,drivers:[{name:'Arjun Malhari',code:'MAL',num:60,skill:.91,aggression:.7},{name:'Lucia Ferranova',code:'FER',num:29,skill:.88,aggression:.5}]},
 {id:'glasswing',name:'Glasswing',short:'GLA',primary:'#d5dbe3',secondary:'#4b2e83',accent:'#9ef01a',pattern:'cells',pace:.89,tier:3,drivers:[{name:'Oskar Brandvik',code:'BRA',num:33,skill:.89,aggression:.5},{name:'Dele Okonjo',code:'OKO',num:74,skill:.87,aggression:.8}]},
 {id:'moorgate',name:'Moorgate Engineering',short:'MOO',primary:'#2f5d3a',secondary:'#d8c690',accent:'#f8f5e6',pattern:'pinstripe',pace:.86,tier:2,drivers:[{name:'Callum Threlkeld',code:'THR',num:51,skill:.88,aggression:.4},{name:'Bruna Salvatera',code:'SAL',num:36,skill:.85,aggression:.6}]},
 {id:'zephyrine',name:'Zephyrine',short:'ZEP',primary:'#8ad4ff',secondary:'#20304a',accent:'#ff8fc7',pattern:'waves',pace:.84,tier:2,drivers:[{name:'Theo Marchetaux',code:'MAR',num:67,skill:.86,aggression:.6},{name:'Kaia Renholm',code:'REN',num:48,skill:.84,aggression:.5}]},
 {id:'basalt',name:'Basalt Racing',short:'BAS',primary:'#3a3d42',secondary:'#ff3864',accent:'#d7d9dd',pattern:'facets',pace:.82,tier:2,drivers:[{name:'Viktor Dragomir',code:'DRA',num:56,skill:.84,aggression:.9},{name:'Sami Kortelin',code:'KOR',num:39,skill:.83,aggression:.5}]},
 {id:'pampero',name:'Pampero',short:'PAM',primary:'#ffe45e',secondary:'#00695c',accent:'#103c36',pattern:'diagonal',pace:.80,tier:1,drivers:[{name:'Joaquin Belgrano',code:'BEL',num:82,skill:.82,aggression:.7},{name:'Mina Castellanes',code:'CAS',num:61,skill:.80,aggression:.5}]},
 {id:'southerly',name:'Southerly GP',short:'SOU',primary:'#101418',secondary:'#6be3d6',accent:'#f05a7e',pattern:'topo',pace:.78,tier:1,drivers:[{name:'Finn Aratapu',code:'ATA',num:93,skill:.81,aggression:.6},{name:'Wren Halloway',code:'HAL',num:85,skill:.79,aggression:.5}]}
];
export const PLAYER_NUM = 64;
export const teamById = id => TEAMS.find(t => t.id === id);
