// layout.js: where everything stands. 1 unit = 1 cm, counter top at y = 0, window behind (-z), baker in front (+z).
// Along the counter from left to right: tray, bowl, board, range. The oven is inside the range, under the ring.
export const COUNTER = { x0: -118, x1: 36.5, z0: -57, z1: 17 };
export const ROOM = { x0: -180, x1: 170, y0: -92, y1: 170, z0: -58, z1: 210 };
export const WINDOW = { x: -29, y: 43, hx: 79, hy: 31, pitch: 39.5 };
export const TRAY = [-48, 0.16, -20];               // the tray's own place, in the light by the window (counter is honed soapstone)
export const TRAY_IN = [67, -39.5, -12];            // the tray, home on the oven rack
export const BOWL = [-8, 0, -13];
export const BOWL_NEAR = [-45, 0, 8.0];              // where the bowl stands while you shape lumps: in front of the tray, under your hand
export const BOARD = [13.6, 0, -15];                 // tucked under the bowl's rim, so that the bowl is in the picture while you cut
export const RANGE = { x: 67, w: 60, z0: -55, z1: 17, top: 0.5 };
export const RING = [73, 0.5, -13];                 // centre of the gas ring, on the hob
export const REST = [48.6, 1.1, -13];               // the cold iron plate beside it, where a pan goes to stop
export const PAN_Y = 3.3;                           // where the bottom of a pan sits on the grate over the ring
export const KNOB = [67, -7.2, 17.6];               // its axis points at the baker (+z)
export const OVEN = { x: 67, hx: 23, y0: -56, y1: -17, z0: -38, z1: 13.4, rack: -39.5, door: { hinge: -59.5, top: -14.8, z: 17 }, glass: { y: -36, hx: 21, hy: 12.5 }, bulb: [84, -20.5, -30] };
