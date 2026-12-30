/**
 * Warm pastoral low-poly palette tuned for ACESFilmicToneMapping & crisp terrain readability.
 */
export const PALETTES = {
  pastoralValley: {
    name: 'Pastoral Valley',
    sky: 0x5ca4eb,
    skyZenith: 0x1e60bf,
    skyMid: 0x58a2eb,
    skyHorizon: 0xb6dcf7,
    sunGlowColor: 0xfff0cc,
    fogColor: 0xb2d8f3,
    fogDensity: 0.00245,
    ambientLight: 0xd6e8fa,
    ambientIntensity: 0.3,
    hemiSky: 0x93cefc,
    hemiGround: 0x3b4a36,
    hemiIntensity: 0.78,
    sunColor: 0xffeac8,
    sunIntensity: 1.88,
    // Terrain vertex colors
    grassLow: 0x628052,
    grassMid: 0x769460,
    grassHigh: 0x8aa372,
    cliffBrown: 0x7e7264,
    cliffRock: 0x6d747c,
    cliffDark: 0x4f555d,
    roadDirt: 0xb3a286,
    shoreSand: 0xb2aa8c,
    water: 0x4892ab,
    // Props & tiles
    stoneLight: 0xa4acb2,
    stoneMid: 0x7d858c,
    stoneDark: 0x596068,
    woodDark: 0x5e4939,
    woodMid: 0x83664b,
    woodWarm: 0xa67e56,
    foliageDark: 0x466345,
    foliageMid: 0x5d7d55,
    soilTilled: 0x664731,
    soilRidge: 0x543825,
    pathStone: 0x9ea3a6,
    pathMortar: 0x7d8180,
    wheatGreen: 0x6aa348,
    wheatGold: 0xe6be4c,
    cropAccent: 0xf4d678,
    oreIron: 0x8c776b,
    oreCrystal: 0x66d8f2,
  },
};

export function getPalette(key = 'pastoralValley') {
  return PALETTES[key] || PALETTES.pastoralValley;
}
