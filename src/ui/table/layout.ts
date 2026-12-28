/* The table screen's geometry for a phone screen: the felt, each seat's spot, the board and the strips for the header,
   the coach and the action bar. One function, so everything on the table agrees. Pure. */

/** the header's strip under the status bar: a gap clear of the status bar and Dynamic Island, then its 58 px row. The gap
    also clears the soft blur iOS 26 draws under the status bar of a Home Screen app, which reaches a little below
    safe-area-inset-top and no page can turn off. */
export const HEADER_GAP_UNDER_STATUS_BAR_PX = 20;
export const HEADER_ROW_PX = 58;
export const HEADER_PX = HEADER_GAP_UNDER_STATUS_BAR_PX + HEADER_ROW_PX;
/** the action bar: a row of bet sizes over the row of moves */
export const SIZE_ROW_PX = 44;
export const MOVE_ROW_PX = 50;
const ROW_GAP_PX = 8;
export const BAR_PX = SIZE_ROW_PX + ROW_GAP_PX + MOVE_ROW_PX;
export const PLATE_HEIGHT_PX = 36;

export interface SeatSpot {
  /** center of the seat's plate */
  x: number;
  y: number;
  /** the side of the plate that faces the pot */
  inner: 'left' | 'right';
  /** at the top of the table: cards turned over hang under the plate, clear of the header */
  cardsBelow: boolean;
}
export interface TableGeometry {
  width: number;
  height: number;
  felt: {left: number; top: number; width: number; height: number; radius: number};
  plateWidth: number;
  /** by seat; 0 is you */
  seats: SeatSpot[];
  /** your two cards, side by side at the foot of the felt */
  hole: {x: number; y: number; width: number};
  board: {x: number; y: number; width: number};
  pot: {x: number; y: number};
  /** the name of your hand, between the board and your cards */
  handName: {x: number; y: number; size: number};
  /** the middle of the foot of your own chips, right of your cards, and how wide one chip is */
  yourStack: {x: number; y: number; chip: number};
  /** width of one chip in the pot's pile; null: no room for a pile over the pot's label */
  potChip: number | null;
  /** folded cards on one side of the pot, burned ones on the other */
  muck: {x: number; y: number};
  burned: {x: number; y: number};
  coachTop: number;
  coachBottom: number;
  barTop: number;
}

const clamp = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));
/** from a plate's center: up to the top of its cards, and down to the foot of its bet */
const PLATE_REACH_UP_PX = 33;
const PLATE_REACH_DOWN_PX = 28;
/** a bet under a plate at the top of the table reaches lower */
const TOP_PLATE_REACH_DOWN_PX = 36;
/** how far a side plate's bet reaches in past the plate */
const BET_REACH_PX = 16;
/** the coach's card fills this room whatever it says, so nothing on the table moves as it talks: as much as its longest
    advice needs, and on a short screen as much as one thing at a time needs */
const COACH_PX = 255;
const COACH_COMPACT_PX = 154;
const SHORT_SCREEN_PX = 480;
/** the table keeps this much, the gap under it included */
const LEAST_TABLE_PX = 308;
const EDGE_PX = 6;
const POT_HEIGHT_PX = 24;
const POT_GAP_PX = 5;
/** the name of your hand needs this much between the board and your cards */
const HAND_NAME_PX = 18;
/** a pile of the pot's chips, five high */
const POT_PILE_PX = 36;
/** from the pot to the muck and to the burned cards */
const PILE_REACH_PX = 60;
/** room for this many columns of your chips */
export const YOUR_STACK_COLUMNS = 5;

/** `coachShown`: the coach's card needs room under the felt (Hints, Optimal); with the coach off the felt grows into it */
export function tableGeometry(
  width: number,
  height: number,
  safeTop: number,
  safeBottom: number,
  coachShown: boolean,
  players: number,
): TableGeometry {
  const top = safeTop + HEADER_PX;
  const barTop = height - Math.max(safeBottom, 10) - BAR_PX;
  const coachRoom = !coachShown
    ? 0
    : barTop - top < SHORT_SCREEN_PX
      ? COACH_COMPACT_PX
      : Math.min(COACH_PX, barTop - top - LEAST_TABLE_PX);
  const tableBottom = barTop - coachRoom - 8;
  const tableHeight = tableBottom - top;
  const small = tableHeight < 300;

  const holeWidth = Math.round(clamp(44, Math.min(width * 0.17, tableHeight * 0.19), 80));
  const holeHeight = holeWidth * 1.4;
  const plateWidth = Math.round(players > 6 ? clamp(58, width * 0.18, 76) : clamp(68, width * 0.22, 92));

  // the plates sit on the rail, the top ones' cards peeking over it
  const railTop = top + PLATE_REACH_UP_PX;
  const railBottom = tableBottom - holeHeight * 0.5;
  const rx = width / 2 - plateWidth / 2 - EDGE_PX;
  const ry = Math.min((railBottom - railTop) / 2, rx * 1.5);
  const cx = width / 2;
  const cy = (railTop + railBottom) / 2;
  const topY = cy - ry;
  const holeTop = cy + ry - holeHeight / 2;

  // the lowest side plates and their bets clear your plate and the bet over it
  const lowY = holeTop + holeHeight - 80;
  const cornerY = topY + (small ? 10 : 20);
  const upperY = players > 6 ? (cornerY + lowY) / 2 : topY + (lowY - topY) * (small ? 0.15 : 0.32);
  const edgeX = EDGE_PX + plateWidth / 2;
  const topGap = (width - 2 * edgeX) / 3;
  // the left half of the table from your left hand up; the right half mirrors it
  const leftSide = players === 2 ? [] : [lowY, upperY].map((y) => ({x: edgeX, y, cardsBelow: false}));
  if (players > 6)
    leftSide.push({x: edgeX, y: cornerY, cardsBelow: false}, {x: edgeX + topGap, y: topY, cardsBelow: true});
  const seats: SeatSpot[] = [
    {
      x: cx - holeWidth - 12 - plateWidth / 2,
      y: holeTop + holeHeight - PLATE_HEIGHT_PX / 2,
      inner: 'right',
      cardsBelow: false,
    },
    ...leftSide.map((spot) => ({...spot, inner: 'right' as const})),
    ...(players > 6 ? [] : [{x: cx, y: topY, inner: 'right' as const, cardsBelow: true}]),
    ...leftSide.toReversed().map((spot) => ({...spot, x: width - spot.x, inner: 'left' as const})),
  ];

  // the board takes the width between the side plates' cards where it fits between the two rows of them, and else
  // the width between their bets; the pot and the board sit midway between the top plates and your cards
  const cardWidth = (room: number) => Math.round(clamp(24, Math.min((room - 16) / 5, tableHeight * 0.135), 58));
  const wide = cardWidth(width - 2 * (EDGE_PX + 66));
  // under the upper row's bets, and leaving the pot room under the top plate's
  const rowTop = Math.max(upperY + PLATE_REACH_DOWN_PX, topY + TOP_PLATE_REACH_DOWN_PX + POT_HEIGHT_PX + POT_GAP_PX);
  const rowBottom = lowY - PLATE_REACH_UP_PX;
  const betweenRows = players === 6 && rowBottom - rowTop >= wide * 1.4;
  const boardWidth =
    players === 2 || betweenRows ? wide : cardWidth(width - 2 * (EDGE_PX + plateWidth + BET_REACH_PX + 2));
  const boardHeight = boardWidth * 1.4;
  const middleY = betweenRows
    ? (rowTop + rowBottom) / 2
    : (topY + TOP_PLATE_REACH_DOWN_PX + holeTop + POT_HEIGHT_PX + POT_GAP_PX) / 2;
  // where your hand's name has no room under the board, the board and the pot give up the gap over them
  const gap = holeTop - middleY - boardHeight / 2;
  const boardY = middleY - clamp(0, HAND_NAME_PX - gap, Math.max(0, gap - 3));
  const pot = {x: cx, y: boardY - boardHeight / 2 - POT_GAP_PX - POT_HEIGHT_PX / 2};
  // where the pot has moved up they lie a little lower than it, clear of the bets over them
  const burnedY = pot.y + (middleY - boardY) / 2;
  // your chips stand between your cards and the edge, under the bet of the seat on your right
  const stackLeft = cx + holeWidth + 12;
  const pileRoom = pot.y - POT_HEIGHT_PX / 2 - (topY + TOP_PLATE_REACH_DOWN_PX);
  return {
    width,
    height,
    felt: {left: cx - rx - 4, top: topY, width: 2 * rx + 8, height: 2 * ry, radius: Math.min(ry, rx * 0.8)},
    plateWidth,
    seats,
    hole: {x: cx, y: cy + ry, width: holeWidth},
    board: {x: cx, y: boardY, width: boardWidth},
    pot,
    handName: {x: cx, y: (boardY + boardHeight / 2 + holeTop) / 2, size: gap < HAND_NAME_PX ? 17 : 22},
    yourStack: {
      x: (stackLeft + width - EDGE_PX) / 2,
      y: holeTop + holeHeight,
      chip: Math.min(20.5, (width - EDGE_PX - stackLeft) / YOUR_STACK_COLUMNS - 1.5),
    },
    potChip: pileRoom >= POT_PILE_PX ? 22 : null,
    muck: {x: cx - PILE_REACH_PX, y: pot.y},
    burned: {x: cx + PILE_REACH_PX, y: burnedY},
    coachTop: tableBottom + 8,
    coachBottom: barTop - 8,
    barTop,
  };
}
