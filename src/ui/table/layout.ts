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
  felt: {left: number; top: number; width: number; height: number};
  plateWidth: number;
  /** by seat; 0 is you */
  seats: SeatSpot[];
  /** your two cards, side by side at the foot of the felt */
  hole: {x: number; y: number; width: number};
  board: {x: number; y: number; width: number};
  pot: {x: number; y: number};
  coachTop: number;
  coachBottom: number;
  barTop: number;
}

const clamp = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));
/** the opponents sit on this arc of the rail, measured from your seat: they never crowd your cards */
const FIRST_SEAT_DEGREES = 54;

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
  const coachRoom = coachShown ? clamp(134, (barTop - top) * 0.42, 260) : 0;
  const tableBottom = barTop - coachRoom - 8;
  const tableHeight = tableBottom - top;

  const holeWidth = Math.round(clamp(44, Math.min(width * 0.17, tableHeight * 0.19), 80));
  const holeHeight = holeWidth * 1.4;
  const plateWidth = Math.round(players > 6 ? clamp(58, width * 0.18, 76) : clamp(68, width * 0.22, 92));

  // the plates sit on the rail, the top ones' cards peeking over it
  const railTop = top + 34;
  const railBottom = tableBottom - holeHeight * 0.5;
  const rx = width / 2 - plateWidth / 2 - 6;
  const ry = Math.min((railBottom - railTop) / 2, rx * 1.5);
  const cx = width / 2;
  const cy = (railTop + railBottom) / 2;

  const opponents = players - 1;
  const seats: SeatSpot[] = [
    {x: cx - holeWidth - 12 - plateWidth / 2, y: cy + ry + holeHeight * 0.5 - 18, inner: 'right', cardsBelow: false},
  ];
  for (let k = 0; k < opponents; k++) {
    const degrees = opponents === 1 ? 180 : FIRST_SEAT_DEGREES + ((360 - 2 * FIRST_SEAT_DEGREES) * k) / (opponents - 1);
    const angle = (degrees * Math.PI) / 180;
    const x = cx - rx * Math.sin(angle);
    seats.push({
      x,
      y: cy + ry * Math.cos(angle),
      inner: x > cx + 1 ? 'left' : 'right',
      cardsBelow: Math.cos(angle) < -0.75,
    });
  }

  // nine players leave the board the width between the side plates and their bets; so does a short screen
  const small = tableHeight < 300;
  const boardRoom = players > 6 || (small && players > 2) ? width - 2 * (plateWidth + 6) - 40 : width * 0.72;
  const boardWidth = Math.round(clamp(24, Math.min((boardRoom - 16) / 5, tableHeight * 0.135), 58));
  const boardHeight = boardWidth * 1.4;
  const boardY = cy + (!small ? 10 : players > 6 ? 0 : 6);
  return {
    width,
    height,
    felt: {left: cx - rx - 4, top: cy - ry, width: 2 * rx + 8, height: 2 * ry},
    plateWidth,
    seats,
    hole: {x: cx, y: cy + ry, width: holeWidth},
    board: {x: cx, y: boardY, width: boardWidth},
    pot: {x: cx, y: boardY - boardHeight / 2 - 17},
    coachTop: tableBottom + 8,
    coachBottom: barTop - 8,
    barTop,
  };
}
