// Courses, themes, plans, tests, challenges and achievements
// Bike courses: profile = [[km, elevation m]]. Row courses: waves = [[km, intensity 0..1]].
// level = player level needed to unlock (1 = open from the start).
// maxGrade = steepest real ramp on the course (caps false walls in the height data; default 15%).
// roadFix = [[fromKm, toKm, startHeight]] where the height data is wrong along the road (Luz-Saint-Sauveur sits at 710 m).

export const COURSES = [
  // ---------- Real cycling ----------
  { id: 'champs', type: 'bike', real: true, maxGrade: 0.07, name: 'Champs-Élysées Finale', region: 'Tour de France · Paris, France', dist: 16.0, data: true, level: 1, theme: 'paris', flatRoad: true,
    blurb: 'Two laps of the most famous finish in cycling: cobbled avenue, crowds and the Arc de Triomphe.', profile: [[0.0,  35],  [0.5,  37],  [1.0,  41],  [1.5,  55],  [2.0,  65],  [2.5,  63],  [3.0,  59],  [3.5,  47],  [4.0,  37],  [4.5,  35],  [5.0,  29],  [5.5,  28],  [6.0,  39],  [6.5,  47],  [7.0,  44],  [7.5,  41],  [8.0,  35],  [8.5,  37],  [9.0,  42],  [9.5,  55],  [10.0,  65],  [10.5,  63],  [11.0,  58],  [11.5,  47],  [12.0,  37],  [12.5,  35],  [13.0,  29],  [13.5,  28],  [14.0,  39],  [14.5,  47],  [15.0,  44],  [15.5,  41],  [15.97,  34]], crr: 0.0055, curve: 0.6 },
  { id: 'arenberg', type: 'bike', real: true, maxGrade: 0.05, name: "Trouée d'Arenberg", region: 'Paris–Roubaix · Hell of the North', dist: 2.3, data: true, level: 1, theme: 'cobbles', flatRoad: true,
    blurb: 'Dead-straight cobbles through the Wallers forest. Flat, but brutal rolling resistance.', profile: [[0.0,  22],  [0.5,  23],  [1.0,  24],  [1.5,  27],  [2.0,  33],  [2.32,  36]], crr: 0.011, curve: 0.05, cobbles: [0, 9], allCobbles: true },
  { id: 'richmond', type: 'bike', real: true, maxGrade: 0.09, name: 'Richmond Park Loop', region: 'London · Royal park', dist: 12.9, data: true, level: 1, theme: 'park',
    blurb: "London's favourite training loop: rolling parkland, ancient oaks and Sawyer's Hill.", profile: [[0.0,  39],  [0.5,  52],  [1.0,  56],  [1.5,  43],  [2.0,  32],  [2.5,  26],  [3.0,  26],  [3.5,  25],  [4.0,  19],  [4.5,  45],  [5.0,  52],  [5.5,  54],  [6.0,  50],  [6.5,  29],  [7.0,  14],  [7.5,  9],  [8.0,  10],  [8.5,  13],  [9.0,  9],  [9.5,  9],  [10.0,  7],  [10.5,  18],  [11.0,  21],  [11.5,  28],  [12.0,  29],  [12.5,  32],  [12.86,  39]], curve: 1 },
  { id: 'boxhill', type: 'bike', real: true, maxGrade: 0.09, name: 'Box Hill Zig Zag', region: 'Surrey Hills · London 2012 Olympic road race', dist: 2.3, data: true, level: 1, theme: 'surrey',
    blurb: "Burford Bridge to the summit café: the National Trust's famous zig-zag road.", profile: [[0.0,  56],  [0.5,  83],  [1.0,  112],  [1.5,  138],  [2.0,  163],  [2.33,  177]], curve: 0.8 },
  { id: 'kwaremont', type: 'bike', real: true, maxGrade: 0.22, name: 'Oude Kwaremont & Paterberg', region: 'Tour of Flanders · Belgium', dist: 4.2, data: true, level: 2, theme: 'flanders',
    blurb: 'Two legendary cobbled bergs of De Ronde, with steep ramps hitting 20%.', profile: [[0.0,  49],  [0.5,  33],  [1.0,  30],  [1.5,  76],  [2.0,  83],  [2.5,  82],  [3.0,  82],  [3.5,  92],  [4.0,  81],  [4.2,  77]], crr: 0.0045, curve: 0.9 },
  { id: 'bigsur', type: 'bike', real: true, name: 'Big Sur Coast', region: 'California · Pacific Coast Highway', dist: 14.0, data: true, level: 2, theme: 'pacific',
    blurb: 'Cliff-hugging Highway 1 above the Pacific: rolling, windswept and stunning at sunset.', profile: [[0.0,  85],  [0.5,  96],  [1.0,  126],  [1.5,  156],  [2.0,  167],  [2.5,  145],  [3.0,  135],  [3.5,  114],  [4.0,  85],  [4.5,  55],  [5.0,  26],  [5.5,  22],  [6.0,  41],  [6.5,  53],  [7.0,  78],  [7.5,  59],  [8.0,  48],  [8.5,  47],  [9.0,  50],  [9.5,  44],  [10.0,  45],  [10.5,  44],  [11.0,  35],  [11.5,  34],  [12.0,  30],  [12.5,  32],  [13.0,  28],  [13.5,  11],  [14.0,  9]], curve: 1.4 },
  { id: 'calobra', type: 'bike', real: true, maxGrade: 0.13, name: 'Sa Calobra', region: 'Mallorca · Serra de Tramuntana', dist: 14.8, data: true, level: 3, theme: 'med',
    blurb: 'From the turquoise cove to the Coll dels Reis: a tied-in-a-knot ribbon of hairpins.', profile: [[0.0,  15],  [0.5,  61],  [1.0,  89],  [1.5,  121],  [2.0,  182],  [2.5,  177],  [3.0,  208],  [3.5,  251],  [4.0,  304],  [4.5,  335],  [5.0,  343],  [5.5,  398],  [6.0,  442],  [6.5,  480],  [7.0,  509],  [7.5,  549],  [8.0,  585],  [8.5,  640],  [9.0,  644],  [9.5,  709],  [10.0,  686],  [10.5,  660],  [11.0,  620],  [11.5,  581],  [12.0,  565],  [12.5,  556],  [13.0,  549],  [13.5,  565],  [14.0,  566],  [14.5,  596],  [14.81,  568]], curve: 1 },
  { id: 'alpe', type: 'bike', real: true, maxGrade: 0.13, name: "Alpe d'Huez", region: 'Tour de France · French Alps', dist: 14.9, level: 1, data: true, theme: 'alpine',
    blurb: '21 numbered hairpins, Dutch Corner and the crowds. The most famous climb in the Tour.', profile: [[0.0,  718],  [0.5,  718],  [1.0,  718],  [1.5,  725],  [2.0,  770],  [2.5,  817],  [3.0,  868],  [3.5,  917],  [4.0,  969],  [4.5,  1019],  [5.0,  1054],  [5.5,  1093],  [6.0,  1134],  [6.5,  1181],  [7.0,  1215],  [7.5,  1263],  [8.0,  1299],  [8.5,  1358],  [9.0,  1386],  [9.5,  1439],  [10.0,  1473],  [10.5,  1505],  [11.0,  1561],  [11.5,  1598],  [12.0,  1645],  [12.5,  1671],  [13.0,  1712],  [13.5,  1762],  [14.0,  1789],  [14.5,  1820],  [14.9,  1817]], spectators: true, curve: 0.6 },
  { id: 'tourmalet', type: 'bike', real: true, maxGrade: 0.13, roadFix: [[0, 2.3, 710]], name: 'Col du Tourmalet', region: 'Tour de France · Pyrenees', dist: 18.2, data: true, level: 5, theme: 'pyrenees',
    blurb: "Luz-Saint-Sauveur to the highest paved pass in the Pyrenees, past the Barèges ski slopes.", profile: [[0.0,  710],  [0.5,  738],  [1.0,  778],  [1.5,  822],  [2.0,  859],  [2.5,  887],  [3.0,  931],  [3.5,  972],  [4.0,  998],  [4.5,  1043],  [5.0,  1082],  [5.5,  1118],  [6.0,  1164],  [6.5,  1196],  [7.0,  1243],  [7.5,  1285],  [8.0,  1316],  [8.5,  1366],  [9.0,  1402],  [9.5,  1427],  [10.0,  1453],  [10.5,  1479],  [11.0,  1518],  [11.5,  1552],  [12.0,  1586],  [12.5,  1625],  [13.0,  1683],  [13.5,  1718],  [14.0,  1740],  [14.5,  1778],  [15.0,  1839],  [15.5,  1877],  [16.0,  1921],  [16.5,  1941],  [17.0,  1991],  [17.5,  2049],  [18.0,  2089],  [18.22,  2117]], spectators: true, curve: 1 },
  { id: 'trollstigen', type: 'bike', real: true, maxGrade: 0.12, name: 'Trollstigen', region: "Norway · The Troll's Ladder", dist: 7.5, data: true, level: 5, theme: 'norway',
    blurb: '11 hairpins stacked up a sheer valley wall, with waterfalls thundering beside the road.', profile: [[0.0,  52],  [0.5,  94],  [1.0,  134],  [1.5,  176],  [2.0,  219],  [2.5,  262],  [3.0,  305],  [3.5,  348],  [4.0,  399],  [4.5,  443],  [5.0,  484],  [5.5,  530],  [6.0,  573],  [6.5,  616],  [7.0,  661],  [7.48,  701]], curve: 0.8 },
  { id: 'ventoux', type: 'bike', real: true, maxGrade: 0.13, name: 'Mont Ventoux', region: 'Tour de France · Provence', dist: 21.2, data: true, level: 6, theme: 'ventoux',
    blurb: "The Giant of Provence from Bédoin: beech forest, then the bare white moonscape to the summit.", profile: [[0.0,  318],  [0.5,  314],  [1.0,  328],  [1.5,  341],  [2.0,  358],  [2.5,  378],  [3.0,  404],  [3.5,  431],  [4.0,  460],  [4.5,  490],  [5.0,  513],  [5.5,  529],  [6.0,  559],  [6.5,  617],  [7.0,  678],  [7.5,  730],  [8.0,  768],  [8.5,  813],  [9.0,  873],  [9.5,  916],  [10.0,  968],  [10.5,  1006],  [11.0,  1058],  [11.5,  1117],  [12.0,  1164],  [12.5,  1209],  [13.0,  1246],  [13.5,  1302],  [14.0,  1344],  [14.5,  1380],  [15.0,  1422],  [15.5,  1436],  [16.0,  1490],  [16.5,  1519],  [17.0,  1539],  [17.5,  1587],  [18.0,  1617],  [18.5,  1657],  [19.0,  1711],  [19.5,  1760],  [20.0,  1777],  [20.5,  1838],  [21.0,  1879],  [21.2,  1897]], spectators: true, curve: 1 },
  { id: 'stelvio', type: 'bike', real: true, maxGrade: 0.14, name: 'Passo dello Stelvio', region: "Giro d'Italia · Italian Alps", dist: 23.9, data: true, level: 8, theme: 'stelvio',
    blurb: "Prato to the 2,758 m pass: 48 hairpins up a wall of snow. The Cima Coppi.", profile: [[0.0,  908],  [0.5,  909],  [1.0,  915],  [1.5,  933],  [2.0,  950],  [2.5,  994],  [3.0,  1021],  [3.5,  1053],  [4.0,  1075],  [4.5,  1109],  [5.0,  1137],  [5.5,  1169],  [6.0,  1206],  [6.5,  1235],  [7.0,  1290],  [7.5,  1294],  [8.0,  1324],  [8.5,  1367],  [9.0,  1407],  [9.5,  1449],  [10.0,  1468],  [10.5,  1515],  [11.0,  1534],  [11.5,  1594],  [12.0,  1622],  [12.5,  1672],  [13.0,  1723],  [13.5,  1771],  [14.0,  1805],  [14.5,  1853],  [15.0,  1916],  [15.5,  1953],  [16.0,  1999],  [16.5,  2059],  [17.0,  2112],  [17.5,  2162],  [18.0,  2208],  [18.5,  2250],  [19.0,  2301],  [19.5,  2350],  [20.0,  2391],  [20.5,  2446],  [21.0,  2487],  [21.5,  2536],  [22.0,  2586],  [22.5,  2624],  [23.0,  2673],  [23.5,  2725],  [23.93,  2760]], spectators: true, curve: 0.7 },

  // ---------- Real rowing ----------
  { id: 'dorney', type: 'row', real: true, name: 'Dorney Lake', region: 'Eton · London 2012 Olympic course', dist: 2.0, data: true, level: 1, theme: 'dorney', lanes: true, straight: true,
    blurb: 'The Olympic 2,000 m: buoyed lanes, still water and grandstands at the finish.', waves: [[0.0,  0.05],  [1.98,  0.08]] },
  { id: 'henley', type: 'row', real: true, name: 'Henley Royal Regatta', region: 'River Thames · Henley-on-Thames', dist: 1.4, data: true, level: 1, theme: 'henley', lanes: true, straight: true,
    blurb: 'Temple Island to the finish by Phyllis Court: 1 mile 550 yards of booms, meadows and boathouses.', waves: [[0.0,  0.08],  [0.65,  0.12],  [1.36,  0.08]] },
  { id: 'rotsee', type: 'row', real: true, name: 'Rotsee', region: "Lucerne, Switzerland · 'Lake of the Gods'", dist: 2.0, data: true, level: 1, theme: 'rotsee', lanes: true, straight: true,
    blurb: 'A sheltered forest lake with famously flat water. World Cup classic.', waves: [[0.0,  0.02],  [1.98,  0.03]] },
  { id: 'boatrace', type: 'row', real: true, name: 'The Boat Race', region: 'River Thames · Putney to Mortlake', dist: 6.7, data: true, level: 2, theme: 'london', river: 70,
    blurb: 'The Championship Course: Hammersmith Bridge, the Surrey bend and Barnes Bridge.', waves: [[0.0,  0.15],  [1.97,  0.35],  [3.44,  0.55],  [4.92,  0.3],  [6.69,  0.2]], bridges: [0.9, 2.6, 5.9], curve: 1.4 },
  { id: 'bled', type: 'row', real: true, name: 'Lake Bled', region: 'Slovenia · Julian Alps', dist: 2.0, data: true, level: 2, theme: 'bled', lanes: true, straight: true,
    blurb: 'Rowing past the island church, under the cliff-top castle, with the Alps behind.', waves: [[0.0,  0.04],  [1.98,  0.06]] },
  { id: 'charles', type: 'row', real: true, name: 'Head of the Charles', region: 'Boston, USA · October', dist: 3.7, data: true, level: 3, theme: 'charles', river: 60,
    blurb: 'The world’s biggest head race: seven bridges, tight turns and blazing autumn trees.', waves: [[0.0,  0.1],  [1.94,  0.25],  [3.72,  0.15]], bridges: [0.5, 1.3, 2.0, 2.6, 3.3, 3.9, 4.5], curve: 1.6 },
  { id: 'canal', type: 'row', real: true, name: 'Grand Canal', region: 'Venice, Italy', dist: 3.6, data: true, level: 4, theme: 'venice', river: 45,
    blurb: 'Down the reversed-S past palazzi, under the Rialto Bridge, out to San Marco.', waves: [[0.0,  0.1],  [3.64,  0.2]], bridges: [1.9], curve: 1.3 },
  { id: 'como', type: 'row', real: true, name: 'Lake Como Tour', region: 'Bellagio, Italy', dist: 6.7, data: true, level: 5, theme: 'como', river: 600,
    blurb: 'Open-water touring beneath mountains and lakeside villas. Afternoon breeze kicks up a chop.', waves: [[0.0,  0.2],  [2.51,  0.45],  [4.18,  0.7],  [6.69,  0.35]], curve: 0.7 },

];

// sky: elevation/azimuth of the sun in degrees. amp: terrain relief. trees: [type, density 0..1]
export const THEMES = {
  paris: { sun: [38, 140], fog: 0x9fb3c8, fogD: 0.0009, amp: 6, grass: [0x5a7d3a, 0x6f8f45], rock: 0x8a8378, trees: [['plane', 0.25]], road: 'cobbleLight', buildings: { h: [18, 24], color: [0xe8dcc3, 0xd9cbb0, 0xe2d6bf], gap: 30 }, spectators: true, landmarks: ['arc', 'eiffel'], roadW: 14 },
  cobbles: { sun: [30, 200], fog: 0xa9b6bd, fogD: 0.0012, amp: 4, grass: [0x4c6b2e, 0x5d7a35], rock: 0x7b7468, trees: [['broadleaf', 0.9]], road: 'asphalt', roadW: 5, turb: 6, spectators: true },
  park: { sun: [42, 160], fog: 0xb5c6d4, fogD: 0.0008, amp: 14, grass: [0x6b8a3c, 0x87a047, 0xa89a5a], rock: 0x8b8475, trees: [['oak', 0.35]], road: 'asphalt', roadW: 6, deer: true },
  surrey: { sun: [35, 230], fog: 0xb0c2cf, fogD: 0.0009, amp: 45, grass: [0x4f7a2f, 0x648a38], rock: 0x9a958a, trees: [['broadleaf', 0.6], ['pine', 0.15]], road: 'asphalt', roadW: 6 },
  flanders: { sun: [25, 210], fog: 0xaab4ba, fogD: 0.0011, amp: 25, grass: [0x5d7f33, 0x7c9440, 0x8d8a4c], rock: 0x7b7468, trees: [['broadleaf', 0.25]], road: 'asphalt', roadW: 5, spectators: true, houses: true },
  pacific: { sun: [8, 255], fog: 0xd9b8a0, fogD: 0.0006, amp: 140, grass: [0x8a8a4a, 0x6e7a3d, 0xa69660], rock: 0x7a6a5a, trees: [['cypress', 0.12], ['pine', 0.08]], road: 'asphalt', roadW: 7, sea: { side: 1 }, water: 0x0e4a6a },
  med: { sun: [55, 150], fog: 0xbfd3e0, fogD: 0.0006, amp: 260, grass: [0x7d7a45, 0x8f8d58], rock: 0xb3a68e, trees: [['pine', 0.18], ['olive', 0.2]], road: 'asphalt', roadW: 5.5, sea: { side: 1, start: true }, water: 0x1690a0 },
  alpine: { sun: [48, 170], fog: 0xb7c9db, fogD: 0.00045, amp: 520, grass: [0x557a35, 0x6b8c3e], rock: 0x7e7b78, snow: 2500, trees: [['pine', 0.55]], road: 'asphalt', roadW: 6, spectators: true, mountains: true, chalets: true },
  pyrenees: { sun: [40, 120], fog: 0xb9cbd8, fogD: 0.0005, amp: 500, grass: [0x5f8a3a, 0x7a9a48], rock: 0x86827c, snow: 2500, trees: [['pine', 0.3], ['broadleaf', 0.15]], road: 'asphalt', roadW: 6, spectators: true, mountains: true },
  norway: { sun: [30, 200], fog: 0xa8bccb, fogD: 0.0006, amp: 520, grass: [0x4d7232, 0x5f8540], rock: 0x6a6c6e, snow: 1100, trees: [['pine', 0.35]], road: 'asphalt', roadW: 5.5, mountains: true, waterfalls: true },
  ventoux: { sun: [52, 190], fog: 0xc8d4dc, fogD: 0.00045, amp: 380, grass: [0x63803a, 0x7d9246], rock: 0xd9d4c8, bareAbove: 1450, trees: [['broadleaf', 0.45], ['pine', 0.25]], road: 'asphalt', roadW: 6, spectators: true, mountains: true, summitTower: true },
  stelvio: { sun: [45, 150], fog: 0xbfcfdd, fogD: 0.00042, amp: 650, grass: [0x587a3a, 0x6f8a48], rock: 0x7a7672, snow: 2150, trees: [['pine', 0.45]], road: 'asphalt', roadW: 5.5, spectators: true, mountains: true, snowWalls: 2400 },

  dorney: { sun: [40, 200], fog: 0xb6c8d6, fogD: 0.0008, amp: 8, grass: [0x5e8a3a, 0x77a046], rock: 0x8b8475, trees: [['broadleaf', 0.25], ['willow', 0.15]], water: 0x335a5c, grandstand: true },
  henley: { sun: [30, 240], fog: 0xb8c4c8, fogD: 0.0009, amp: 30, grass: [0x5a8a35, 0x79a043], rock: 0x8b8475, trees: [['willow', 0.4], ['broadleaf', 0.35]], water: 0x3a5a4a, temple: true, grandstand: true },
  rotsee: { sun: [35, 160], fog: 0xaebfcc, fogD: 0.0008, amp: 60, grass: [0x4c7a30, 0x5e8a38], rock: 0x7c7a72, trees: [['pine', 0.6], ['broadleaf', 0.35]], water: 0x2a4a3e, grandstand: true, mountains: true },
  london: { sun: [22, 230], fog: 0xb2b9c0, fogD: 0.0010, amp: 4, grass: [0x55783a, 0x6a8a45], rock: 0x7b7468, trees: [['plane', 0.35], ['willow', 0.15]], water: 0x4a5a4e, buildings: { h: [8, 22], color: [0xb3a48e, 0x8e6b55, 0xd8d0c0], gap: 60, set: 40 } },
  bled: { sun: [32, 150], fog: 0xb5c8d6, fogD: 0.00055, amp: 300, grass: [0x4f7f32, 0x66903f], rock: 0x8a8a86, snow: 1900, trees: [['pine', 0.55]], water: 0x1d6a6a, mountains: true, island: true },
  charles: { sun: [28, 210], fog: 0xc0c4c4, fogD: 0.0009, amp: 6, grass: [0x6a7d3a, 0x857a3c], rock: 0x7b7468, trees: [['autumn', 0.5]], water: 0x34505a, buildings: { h: [10, 45], color: [0x9c5b45, 0xb8a58c, 0xd0c8b8], gap: 70, set: 45 } },
  venice: { sun: [48, 210], fog: 0xd5c8b4, fogD: 0.0008, amp: 2, grass: [0x8a7d60, 0x9a8a68], rock: 0xb09a7a, trees: [], water: 0x2f6a62, buildings: { h: [12, 22], color: [0xd98c5a, 0xe8c08a, 0xc9603e, 0xe9dcc2, 0xd8a090], gap: 0, set: 0, waterfront: true }, campanile: true },
  como: { sun: [26, 250], fog: 0xc8b9a8, fogD: 0.00045, amp: 600, grass: [0x557d35, 0x6b8a42], rock: 0x7e7a72, snow: 2100, trees: [['broadleaf', 0.4], ['cypress', 0.2]], water: 0x1b5a70, mountains: true, villas: true },

  haunted: { night: true, sun: [-6, 200], moon: true, fog: 0x3b2d58, fogD: 0.0024, amp: 30, grass: [0x4a4a36, 0x5a5240], rock: 0x5a544c, trees: [['dead', 0.6]], road: 'dirt', roadW: 5, ghosts: true, graves: true, pumpkins: true, tint: 0x8a6cff },
  rainbow: { sun: [6, 260], fog: 0xf3c6d8, fogD: 0.0005, sky: true, road: 'rainbow', roadW: 8, clouds: true, gates: true, islands: true, turb: 2 },
  canyon: { sun: [58, 140], fog: 0xe8c9a6, fogD: 0.0005, amp: 180, canyon: true, grass: [0xb5653a, 0xc57a45, 0xd0965a], rock: 0x9c4a2a, trees: [['cactus', 0.12]], road: 'asphalt', roadW: 7, mesas: true },
  volcano: { sun: [12, 230], fog: 0x40302a, fogD: 0.0018, amp: 220, grass: [0x26221f, 0x332b26], rock: 0x1d1a18, trees: [['dead', 0.08]], road: 'asphalt', roadW: 6, lava: true, ash: true, volcano: true, turb: 15 },
  neon: { night: true, sun: [-8, 200], fog: 0x1a1030, fogD: 0.0022, amp: 2, grass: [0x222228, 0x2a2a30], rock: 0x303038, trees: [], water: 0x101828, buildings: { h: [40, 180], color: [0x1b1d26, 0x23202e, 0x14171f], gap: 10, set: 8, neon: true, waterfront: true } },
  jungle: { sun: [55, 120], fog: 0x9fb89a, fogD: 0.0016, amp: 50, grass: [0x2f5e22, 0x3e7a2a], rock: 0x6a6450, trees: [['palm', 0.4], ['jungle', 0.85]], water: 0x5a5032, temples: true },
  fjord: { night: true, sun: [-3, 180], moon: true, fog: 0x1e2c3e, fogD: 0.0009, amp: 420, grass: [0xd8e2ea, 0xc5d2dc], rock: 0x3c4450, snow: 0, trees: [['pine', 0.12]], water: 0x0f2232, icebergs: true, aurora: true, mountains: true },
  ghostship: { night: true, sun: [-4, 220], moon: true, fog: 0x283038, fogD: 0.0025, amp: 70, grass: [0x3a3a30, 0x2e3328], rock: 0x3e3c38, trees: [['dead', 0.3]], water: 0x14202a, wrecks: true, lanterns: true },
};

export const RIVALS = [
  ['Luca Ferraro', 'IT', 0xd23a2c], ['Anouk de Vries', 'NL', 0xff7f1f], ['Mateo Ruiz', 'ES', 0xf2c230], ['Freya Lindqvist', 'SE', 0x2d7fe0],
  ['Kwame Mensah', 'GH', 0x1fa463], ['Hana Sato', 'JP', 0xe94b8a], ['Ollie Bennett', 'GB', 0x7a4de0], ['Chloé Martin', 'FR', 0x18b5c2],
];

// ---------- Workouts ----------
// steps: [seconds, % of threshold] ; 'ramp' handled in app
const W = (name, kind, steps, desc) => ({ name, kind, steps, desc });
export const WORKOUTS = {
  endurance: m => W(`Endurance ${m} min`, 'Endurance', [[300, 0.55], [m * 60 - 600, 0.68], [300, 0.5]], 'Steady zone 2 riding. Builds your aerobic engine and burns fat.'),
  fatburn: m => W(`Fat Burner ${m} min`, 'Fat burn', [[300, 0.5], [m * 60 - 600, 0.63], [300, 0.5]], 'Long, conversational effort where your body burns the highest share of fat.'),
  tempo: n => W(`Tempo ${n}×10`, 'Tempo', [[480, 0.55], ...rep(n, [[600, 0.82], [180, 0.55]]), [300, 0.5]], 'Comfortably hard. Raises the pace you can hold all day.'),
  sweetspot: n => W(`Sweet Spot ${n}×12`, 'Sweet spot', [[540, 0.58], ...rep(n, [[720, 0.9], [240, 0.55]]), [300, 0.5]], 'Just under threshold: the most fitness for the time spent.'),
  threshold: n => W(`Threshold ${n}×${n > 2 ? 10 : 15}`, 'Threshold', [[600, 0.6], ...rep(n, [[n > 2 ? 600 : 900, 0.98], [300, 0.55]]), [300, 0.5]], 'Right at your limit for long blocks. Pushes your FTP up.'),
  vo2: n => W(`VO2 Max ${n}×3`, 'VO2 max', [[600, 0.6], ...rep(n, [[180, 1.15], [180, 0.5]]), [300, 0.5]], 'Hard three-minute efforts that raise your ceiling.'),
  hiit: n => W(`HIIT ${n}×1`, 'HIIT', [[480, 0.55], ...rep(n, [[60, 1.25], [60, 0.45]]), [300, 0.5]], 'Short, sharp efforts. Big calorie burn and afterburn.'),
  sprint: n => W(`Sprints ${n}×20s`, 'Sprint', [[600, 0.6], ...rep(n, [[20, 1.7], [160, 0.5]]), [300, 0.5]], 'All-out bursts to build top-end power.'),
  strength: n => W(`Strength ${n}×6 low cadence`, 'Strength', [[480, 0.58], ...rep(n, [[360, 0.85], [180, 0.55]]), [300, 0.5]], 'Big gear, low cadence (55–65 rpm / 18–20 spm). Builds muscular strength.'),
  recovery: m => W(`Recovery ${m} min`, 'Recovery', [[m * 60, 0.5]], 'Very easy spin to flush the legs.'),
  pyramid: () => W('Pyramid', 'Mixed', [[480, 0.58], [60, 1], [60, 0.5], [120, 1], [120, 0.5], [180, 1], [180, 0.5], [120, 1], [120, 0.5], [60, 1], [300, 0.5]], 'Up and down the ladder at threshold.'),
  overunder: n => W(`Over-Unders ${n}×9`, 'Threshold', [[540, 0.6], ...rep(n, [[120, 0.92], [60, 1.08], [120, 0.92], [60, 1.08], [120, 0.92], [60, 1.08], [240, 0.5]]), [300, 0.5]], 'Surge over threshold, recover just under it. Teaches you to race.'),
};
function rep(n, a) { const o = []; for (let i = 0; i < n; i++) o.push(...a); return o; }

// Plans: weeks, then a function (week, totalWeeks) => array of workout calls
export const PLANS = [
  { id: 'base', name: 'Aerobic Base Builder', goal: 'Long-term strength & endurance', weeks: 12, perWeek: 4, level: 'All levels',
    desc: 'A classic winter base: mostly zone 2, some tempo and strength, building volume by 10% a week with an easy week every fourth.',
    gen: (w) => { const r = w % 4 === 0, m = Math.round(45 + w * 4); return r ? [['recovery', 30], ['endurance', 45], ['tempo', 2]] : [['endurance', m], ['tempo', Math.min(4, 2 + (w >> 2))], ['strength', Math.min(5, 3 + (w >> 2))], ['endurance', m + 20]]; } },
  { id: 'burn', name: 'Fat Loss & Fitness', goal: 'Burn calories & lose weight', weeks: 8, perWeek: 5, level: 'Beginner–intermediate',
    desc: 'Long fat-burning sessions plus HIIT for afterburn. Pair it with a modest calorie deficit.',
    gen: (w) => [['fatburn', 40 + w * 4], ['hiit', Math.min(12, 6 + w)], ['fatburn', 50 + w * 3], ['pyramid'], ['fatburn', 60 + w * 4]] },
  { id: 'ftp', name: 'FTP Booster', goal: 'Raise your threshold power', weeks: 6, perWeek: 4, level: 'Intermediate',
    desc: 'Sweet spot and threshold blocks to push your FTP up, with a re-test at the end.',
    gen: (w, n) => w === n ? [['recovery', 30], ['endurance', 45], ['test', 'ftp20']] : [['sweetspot', Math.min(5, 2 + w >> 0)], ['endurance', 60], ['threshold', w < 3 ? 2 : 3], ['overunder', w < 4 ? 2 : 3]] },
  { id: 'climb', name: "Climber's Program", goal: 'Get faster up the mountains', weeks: 10, perWeek: 4, level: 'Intermediate–advanced',
    desc: 'Long threshold climbs, low-cadence strength and VO2 efforts, finishing on Alpe d’Huez.',
    gen: (w, n) => w === n ? [['recovery', 40], ['vo2', 4], ['course', 'alpe']] : [['strength', Math.min(6, 3 + (w >> 1))], ['threshold', w < 5 ? 2 : 3], ['vo2', Math.min(6, 3 + (w >> 1))], ['course', ['boxhill', 'calobra', 'trollstigen', 'tourmalet'][w % 4]]] },
  { id: 'row2k', name: '2K Row Ready', goal: 'Your best 2,000 m', weeks: 8, perWeek: 4, level: 'All levels',
    desc: 'Steady state, rate-capped pieces and race-pace intervals, ending with a 2K test.',
    gen: (w, n) => w === n ? [['recovery', 25], ['vo2', 3], ['test', 'row2k']] : [['endurance', 40 + w * 3], ['vo2', Math.min(7, 4 + (w >> 1))], ['threshold', 2], ['course', ['henley', 'dorney', 'rotsee', 'bled'][w % 4]]] },
  { id: 'c2', name: 'Couch to 30 Minutes', goal: 'Start from zero', weeks: 4, perWeek: 3, level: 'Beginner',
    desc: 'Gentle sessions that build to 30 minutes of continuous exercise.',
    gen: (w) => [['recovery', 12 + w * 4], ['endurance', 16 + w * 4], ['recovery', 15 + w * 4]] },
  { id: 'gran', name: 'Gran Fondo / 100 km Prep', goal: 'Ride a long sportive', weeks: 16, perWeek: 4, level: 'Intermediate',
    desc: 'Long weekend rides building to 4 hours, with tempo and sweet spot midweek.',
    gen: (w) => { const r = w % 4 === 0; return r ? [['recovery', 40], ['endurance', 60], ['tempo', 2]] : [['sweetspot', Math.min(4, 2 + (w >> 2))], ['endurance', 60], ['tempo', Math.min(4, 2 + (w >> 3))], ['endurance', Math.min(240, 90 + w * 10)]]; } },
  { id: 'hybrid', name: 'Hybrid Strength Endurance', goal: 'Rowing + cycling all-rounder', weeks: 12, perWeek: 5, level: 'Intermediate',
    desc: 'Alternates bike and rower sessions for whole-body fitness: strength pieces, intervals and long steady work.',
    gen: (w) => [['strength', 4], ['endurance', 45 + w * 2], ['hiit', 8], ['sweetspot', 3], ['course', ['boatrace', 'richmond', 'charles', 'kwaremont'][w % 4]]] },
  { id: 'sprint', name: 'Sprint Power', goal: 'Explosive top-end power', weeks: 6, perWeek: 3, level: 'Advanced',
    desc: 'Neuromuscular sprints and VO2 work. Short sessions, maximum effort.',
    gen: (w) => [['sprint', 6 + w], ['vo2', 4 + (w >> 1)], ['endurance', 50]] },
];

export const TESTS = [
  { id: 'ramp', name: 'Ramp Test', machine: 'bike', dur: '15–25 min', desc: 'Power rises 20 W every minute until you can’t hold it. Estimates FTP as 75% of your best minute. The quickest way to find your starting point.' },
  { id: 'ftp20', name: '20-Minute FTP Test', machine: 'any', dur: '45 min', desc: 'Warm up, then hold the highest power you can for 20 minutes. FTP = 95% of the average.' },
  { id: 'row2k', name: '2K Row Test', machine: 'row', dur: '6–9 min', desc: 'The standard rowing test. Your 2K time and average watts set your rowing zones.' },
  { id: 'row500', name: '500 m Sprint', machine: 'row', dur: '1.5–2 min', desc: 'All-out 500 m. Measures anaerobic power.' },
  { id: 'sprint15', name: '15-Second Sprint', machine: 'any', dur: '15 min', desc: 'Warm up, then one flat-out 15-second sprint. Records peak power.' },
  { id: 'row5k', name: '5K Row Test', machine: 'row', dur: '17–25 min', desc: 'Aerobic endurance on the erg. Great to repeat every 6–8 weeks.' },
];

export const ACHIEVEMENTS = [
  ['first', 'First Pedal Stroke', 'Finish any session', s => s.history.length >= 1],
  ['k100', 'Century', '100 km total distance', s => s.totals.dist >= 100000],
  ['k1000', 'Thousand Club', '1,000 km total distance', s => s.totals.dist >= 1e6],
  ['everest', 'Everesting', 'Climb 8,848 m in total', s => s.totals.climb >= 8848],
  ['alpe', 'Dutch Corner', "Finish Alpe d'Huez", s => !!s.prs.alpe],
  ['ventoux', 'Giant Slayer', 'Finish Mont Ventoux', s => !!s.prs.ventoux],
  ['stelvio', 'Cima Coppi', 'Finish the Stelvio', s => !!s.prs.stelvio],
  ['boat', 'Blue', 'Finish The Boat Race course', s => !!s.prs.boatrace],
  ['bridges', 'Under the Bridges', 'Finish the Head of the Charles', s => !!s.prs.charles],
  ['cross', 'Crossover', 'Ride a rowing course or row a cycling course', s => s.history.some(h => h.cross)],
  ['kcal10k', 'Furnace', 'Burn 10,000 kcal in total', s => s.totals.kcal >= 10000],
  ['tested', 'Know Thyself', 'Complete a fitness test', s => s.tests.length >= 1],
  ['streak', 'Habit', 'Train 7 days in a row', s => streak(s) >= 7],
  ['pr5', 'Record Breaker', 'Set 5 personal records', s => (s.prCount || 0) >= 5],
  ['wkg4', 'Four Watts', 'FTP of 4 W/kg or more', s => s.profile.ftp / s.profile.weight >= 4],
  ['sub7', 'Sub-7', '2K row under 7:00', s => s.tests.some(t => t.id === 'row2k' && t.time < 420)],
];
export function streak(s) {
  const days = new Set(s.history.map(h => h.date)); let n = 0; const d = new Date();
  for (; ;) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; if (days.has(k)) { n++; d.setDate(d.getDate() - 1); } else if (n === 0 && d.toDateString() === new Date().toDateString()) { d.setDate(d.getDate() - 1); } else break; }
  return n;
}

// Weekly challenges rotate by week number
export const CHALLENGE_POOL = [
  { id: 'climb', name: 'Mountain Goat', desc: 'Climb 2,000 m this week', goal: 2000, unit: 'm', key: 'climb' },
  { id: 'dist', name: 'Long Haul', desc: 'Cover 100 km this week', goal: 100000, unit: 'km', key: 'dist' },
  { id: 'kcal', name: 'Calorie Crusher', desc: 'Burn 3,000 kcal this week', goal: 3000, unit: 'kcal', key: 'kcal' },
  { id: 'row', name: 'Waterman', desc: 'Row 15 km this week (any machine on a water course)', goal: 15000, unit: 'km', key: 'rowDist' },
  { id: 'sess', name: 'Consistency', desc: 'Complete 5 sessions this week', goal: 5, unit: '', key: 'n' },
  { id: 'time', name: 'Time in the Saddle', desc: 'Train for 5 hours this week', goal: 18000, unit: 'h', key: 'time' },
  { id: 'pr', name: 'Record Week', desc: 'Set 2 personal records this week', goal: 2, unit: '', key: 'prs' },
  { id: 'climbs', name: 'Grand Tour', desc: 'Finish 3 different courses this week', goal: 3, unit: '', key: 'fantasy' },
];

export const CUSTOM = {
  jersey: ['#c8102e', '#ffd100', '#0050b5', '#ffffff', '#111111', '#1fa463', '#ff6a13', '#e94b8a', '#00a3e0', '#6d2077'],
  pattern: ['Solid', 'Hoops', 'Sash', 'Panels'],
  shorts: ['#111111', '#1e2a44', '#ffffff', '#c8102e'],
  helmet: ['#ffffff', '#111111', '#c8102e', '#ffd100', '#0050b5', '#ff6a13'],
  frame: ['#1b1b1d', '#c8102e', '#f2f2f2', '#0a5cc2', '#ffd100', '#2f6b4f', '#8a8d91', '#ff6a13', '#6d2077'],
  finish: ['Gloss', 'Matte', 'Metallic'],
  wheels: ['Shallow alloy', 'Deep carbon', 'Disc rear'],
  tape: ['#111111', '#ffffff', '#c8102e', '#0050b5', '#ffd100'],
  hull: ['#f4f4f0', '#ffd100', '#c8102e', '#0a5cc2', '#111111', '#2f6b4f', '#7a1f2b'],
  deck: ['#f4f4f0', '#1b1b1d', '#c9c2b0'],
  blade: ['#1c3f94', '#ffffff', '#c8102e', '#ffd100', '#111111', '#1fa463', '#8fd3ff'],
  bladeStyle: ['Plain', 'Tipped', 'Striped'],
  skin: ['#f1c7a5', '#e0ac85', '#c68a5f', '#9c6640', '#6e4428', '#4a2c1a'],
};
