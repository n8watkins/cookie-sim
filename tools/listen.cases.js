// listen.cases.js: the loudness table of the design, as something that can be checked: node tools/listen.js table
// [words, what to measure (see listen.js), target (within 2 dB) or [from, to] or null, options]
const quiet = { tail: 0.5 };
module.exports = [
  // fire
  ['fire.tick .1 at=.1', 'peak', -16, quiet], ['fire.tick .9 at=.1', 'peak', -16, quiet],
  ['fire.whoomp .1 at=.1', 'M', [-18, -15], quiet], ['fire.whoomp .5 at=.1', 'M', -16, quiet], ['fire.whoomp 1 at=.1', 'M', [-17, -14], quiet],
  ['fire.level .05', 'Mmid', [-43.5, -41], { t: 4 }], ['fire.level .5', 'Mmid', -39.5, { t: 4 }], ['fire.level 1', 'Mmid', -37, { t: 4 }],
  // room
  ['room.day 0', 'Mmid', [-48, -44], { t: 20 }], ['room.day 0', 'M', [-40, -35], { t: 20 }], ['room.day .35', 'M', [-42, -35], { t: 20 }], ['room.day .62', 'M', [-42, -35], { t: 12 }], ['room.day .82', 'Mmid', -48, { t: 8 }], ['room.day 1', 'Mmid', -48, { t: 20 }], ['room.day 1', 'M', [-47, -38], { t: 20 }],
  // pan
  ['pan.boil level=1 pops=100 foam=.2 hiss=.5 t=4', 'Mmid', -20, quiet], ['pan.boil level=.5 pops=40 foam=.4 hiss=.2 t=4', 'Mmid', [-32, -26], quiet], ['pan.boil level=.1 pops=8 foam=.3 t=4', 'Mmid', [-46, -36], quiet], ['pan.boil level=0 pops=1 foam=0 t=5', 'peak', [-34, -22], quiet], ['pan.boil level=0 foam=1 t=3', 'Mmid', [-38, -31], quiet],
  ['pan.pop .2 at=.1', 'peak', -29.5, quiet], ['pan.pop .6 at=.1', 'peak', -26, quiet], ['pan.pop 1 at=.1', 'peak', -24, quiet],
  ['pan.bump .3 at=.1', 'M', [-42, -30], quiet], ['pan.bump 1 at=.1', 'M', -24, quiet], ['pan.knock .3 at=.1', 'M', [-31, -25], quiet], ['pan.knock 1 at=.1', 'M', -18, quiet], ['pan.lift .7 at=.1', 'M', [-44, -36], quiet],
  ['pan.slide 5 t=2', 'Mmid', [-42, -34], quiet], ['pan.slide 40 t=2', 'Mmid', [-30, -25], quiet], ['pan.press .3 at=.1', 'M', null, quiet], ['pan.press 1 at=.1', 'M', -36, quiet], ['pan.swirl .3 t=2', 'Mmid', [-48, -40], quiet], ['pan.swirl 1 t=2', 'Mmid', [-36, -30], quiet], ['pan.tick .5 at=.1', 'peak', -32, quiet],
  // oven
  ['oven.door .3 t=1.5', 'Mmid', [-35, -28], quiet], ['oven.door 1 t=1.5', 'Mmid', -26, quiet], ['oven.door -1 t=1.5', 'Mmid', -26, quiet], ['oven.open .7 at=.1', 'M', [-27, -21], quiet], ['oven.shut .3 at=.1', 'M', [-32, -25], quiet], ['oven.shut 1 at=.1', 'M', -17, quiet],
  ['oven.rack 8 t=2', 'Mmid', [-36, -28], quiet], ['oven.rack 30 t=2', 'Mmid', -24, quiet], ['oven.home .4 at=.1', 'M', [-26, -19], quiet], ['oven.home 1 at=.1', 'M', -15, quiet], ['fire.level .5; oven.gap .2 t=2', 'Mmid', [-40, -33], quiet], ['fire.level .5; oven.gap 1 t=2', 'Mmid', [-31, -26], quiet],
  ['fire.level .5; oven.glass 1', 'Mmid', -44, { t: 5 }], ['fire.level .5; oven.glass 1; oven.crackle size=.5 gain=1 at=1', 'peak', -30, { t: 2 }], ['fire.level .5; oven.glass 1', 'b28', [-99, -43], { t: 5 }], ['fire.level 1; oven.glass 1', 'b28', [-99, -42], { t: 5 }], ['fire.level 1; oven.glass 1; oven.crackle size=0 at=1', 'b28', [-33, -26], { t: 2 }], ['fire.level 1; oven.glass 1; oven.crackle size=1 at=1', 'b28', [-33, -26], { t: 2 }],
  ['oven.glass 1; oven.crackle size=.5 gain=1 at=1 times=140 every=.02; oven.fizz rate=250 gain=1 at=1 t=2.8', 'M', [-31, -26.5], quiet], ['oven.glass 1; oven.fizz rate=40 gain=1 t=3', 'Mmid', [-48, -38], quiet],
  // tray
  ['tray.lift .7 at=.1', 'M', [-38, -28], quiet], ['tray.thud height=1.5 mass=300 at=.1', 'M', -24, quiet], ['tray.thud height=8 mass=300 at=.1', 'M', [-19, -13], quiet], ['tray.thud height=25 mass=300 at=.1', 'M', -10, quiet], ['tray.thud height=25 mass=0 at=.1', 'M', -10, quiet], ['tray.tick .5 at=.1', 'peak', -30, quiet], ['tray.tick .1 at=.1', 'peak', [-35, -31], quiet], ['tray.salt n=10 k=.5 stuck=0 at=.1', 'peak', [-40, -28], quiet], ['tray.salt n=10 k=.5 stuck=1 at=.1', 'peak', [-46, -34], quiet],
  // time
  ['time.run fizz=1 t=3', 'Mmid', -30, quiet], ['time.run fizz=.3 t=3', 'Mmid', [-50, -40], quiet], ['time.run fizz=1 back=1 t=3', 'Mmid', [-34, -29], quiet],
  // bowl
  ['bowl.pour .06 t=1', 'Mmid', [-56, -42], quiet], ['bowl.pour .5 t=2', 'Mmid', [-37, -31], quiet], ['bowl.pour 1 t=2', 'Mmid', -30, quiet], ['bowl.slump .35 at=.1', 'M', [-40, -31], quiet], ['bowl.slump 1 at=.1', 'M', -26, quiet],
  ['bowl.tap .2 at=.1', 'peak', [-28, -20], quiet], ['bowl.tap .9 at=.1', 'peak', [-17, -12], quiet], ['bowl.crack .4 at=.1', 'peak', -14, quiet], ['bowl.crack 1 at=.1', 'peak', -12, quiet], ['bowl.shell .6 at=.1', 'peak', [-38, -30], quiet], ['bowl.plop .35 at=.1', 'M', [-46, -36], quiet], ['bowl.plop .8 at=.1', 'M', -32, quiet],
  ['bowl.whisk speed=.6 grit=1 wet=.3 t=3', 'Mmid', -23, quiet], ['bowl.whisk speed=.6 grit=.5 wet=.65 t=3', 'Mmid', [-31, -26], quiet], ['bowl.whisk speed=.6 grit=0 wet=1 t=3', 'Mmid', -36, quiet], ['bowl.whisk speed=.15 grit=1 wet=.3 t=3', 'Mmid', [-36, -29], quiet],
  ['bowl.scrape .2 t=2', 'Mmid', [-46, -38], quiet], ['bowl.scrape 1 t=2', 'Mmid', [-31, -26], quiet], ['bowl.flour .06 t=1', 'Mmid', [-60, -46], quiet], ['bowl.flour .5 t=1.5', 'Mmid', [-43, -37], quiet], ['bowl.flour 1 t=1.5', 'Mmid', -36, quiet],
  ['bowl.chips 1 .3 at=.1', 'peak', [-26, -17], quiet], ['bowl.chips 10 .6 at=.1', 'M', [-27, -22], quiet], ['bowl.chips 30 1 at=.1', 'M', -21, quiet], ['bowl.fold speed=.5 stiff=.5 dry=.5 t=3', 'Mmid', [-35, -31], quiet], ['bowl.fold speed=1 stiff=1 dry=0 t=3', 'Mmid', -30, quiet], ['bowl.fold speed=1 stiff=.2 dry=1 t=3', 'Mmid', -30, quiet],
  ['bowl.notch .6 at=.1', 'M', [-43, -34], quiet], ['bowl.knock .2 at=.1', 'M', [-42, -32], quiet], ['bowl.knock 1 at=.1', 'M', [-24, -18], quiet],
  // slab
  ['slab.knife 4 t=2', 'Mmid', [-45, -36], quiet], ['slab.knife 30 t=2', 'Mmid', [-32, -26], quiet], ['slab.line .5 at=.1', 'peak', [-32, -26], quiet], ['slab.rest .35 at=.1', 'peak', [-29, -22], quiet], ['slab.load .3 t=2', 'Mmid', [-44, -36], quiet], ['slab.load .9 t=2', 'Mmid', -32, quiet],
  ['slab.snap size=2 clean=1 force=.3 at=.1', 'M', [-28, -22], quiet], ['slab.snap size=8 clean=1 force=.6 at=.1', 'M', [-22, -18], quiet], ['slab.snap size=10 clean=1 force=.9 at=.1', 'M', -18, quiet], ['slab.snap size=8 clean=0 force=.6 at=.1', 'M', [-23, -17], quiet], ['slab.stab .5 at=.1', 'M', [-18, -13], quiet], ['slab.stab 1 at=.1', 'M', -12, quiet],
  ['slab.tap .4 at=.1', 'M', [-36, -26], quiet], ['slab.tap 1 at=.1', 'M', [-26, -19], quiet], ['slab.skitter 6 .8 at=.1', 'peak', [-32, -22], quiet], ['slab.turn .5 t=2', 'Mmid', [-38, -30], quiet], ['slab.eat 2 at=.1', 'M', [-26, -20], quiet], ['slab.sweep .2 t=2', 'Mmid', [-46, -36], quiet], ['slab.sweep 1 t=2', 'Mmid', [-33, -26], quiet],
  // dough
  ['dough.press .3 t=2', 'Mmid', [-43, -36], quiet], ['dough.press .8 t=2', 'Mmid', -36, quiet], ['dough.stretch .9 t=2', 'Mmid', [-40, -34], quiet], ['dough.tear .4 at=.1', 'M', [-40, -32], quiet], ['dough.tear .8 at=.1', 'M', -30, quiet], ['dough.drop mass=48 height=6 at=.1', 'M', -26, quiet], ['dough.drop mass=300 height=1 at=.1', 'M', [-31, -23], quiet], ['dough.pick .5 at=.1', 'M', [-46, -38], quiet], ['dough.slide 4 t=2', 'Mmid', [-42, -34], quiet], ['dough.slide 30 t=2', 'Mmid', [-31, -26], quiet],
  // eat. The bites are heard with the eyes shut, as in the game: 0.8 dry is a rim, 0.68 a crisp ring inside it, 0.55 the middle, 0.4 cake, 0.12 the wet heart
  ['eat.flop 1 at=.1', 'M', [-33, -27], quiet], ['eat.crack k=.1 dry=.9 thick=.4 at=.1', 'peak', [-26, -16], quiet], ['eat.crack k=.5 dry=.8 thick=1 at=.1', 'M', [-26, -20], quiet], ['eat.crack k=1 dry=.95 thick=1 at=.1', 'M', -18, quiet], ['eat.crack k=.5 dry=.3 thick=1.2 at=.1', 'M', [-38, -28], quiet], ['eat.tear k=.8 wet=0 t=2', 'Mmid', -36, quiet], ['eat.tear k=.8 wet=1 t=2', 'Mmid', [-41, -35], quiet], ['eat.string .4 at=.1', 'peak', -34, quiet], ['eat.crumb .5 at=.1', 'peak', [-42, -33], quiet],
  ...[0, 5, 9, 14].map(seed => ['room.at dark; muffle 1; eat.close u0=.8 u1=1 dry=.8 thick=.8 size=1 at=.6', 'M', -8, { tail: 0.8, seed: seed + 1 }]), ['room.at dark; muffle 1; eat.close u0=.56 u1=.8 dry=.68 thick=1.2 size=1 at=.6', 'M', [-14, -10], quiet], ['room.at dark; muffle 1; eat.close u0=.32 u1=.56 dry=.55 thick=1.3 size=1 at=.6', 'M', -16, quiet], ['room.at dark; muffle 1; eat.close u0=.1 u1=.32 dry=.42 thick=1.4 size=1 at=.6', 'M', [-28, -21], quiet], ['room.at dark; muffle 1; eat.close u0=0 u1=.1 dry=.12 thick=1.4 size=1 at=.6', 'M', [-36, -27], { tail: 1.5 }],
  ['room.at dark; muffle 1; eat.close u0=.8 u1=1 dry=.96 thick=.8 size=1 at=.6', 'M', -8, quiet], ['room.at dark; muffle 1; eat.close u0=.8 u1=1 dry=.8 thick=.6 size=.35 at=.6', 'M', [-13, -8], quiet],
  ['room.at dark; muffle 1; eat.open .5 at=.6', 'M', [-50, -38], quiet], ['room.at dark; muffle 1; eat.close dry=.8 at=.6; eat.chew .5 at=1.5', 'M', [-22, -15], { tail: 0.8, from: 1.4 }], ['room.at dark; muffle 1; eat.close dry=.08 u0=0 u1=.1 at=.6; eat.chew .4 at=2.5', 'M', [-40, -27], { tail: 0.8, from: 2.4 }],
  // card
  ['card.paper .6 at=.1', 'M', [-44, -34], quiet],
];
