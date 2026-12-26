import { legalTurns } from '../public/rules.mjs';

export function openingBoard() {
  const points = Array(24).fill(0);
  for (const [point, count] of [[1, 2], [12, 5], [17, 3], [19, 5]]) {
    points[point - 1] = count;
    points[24 - point] = -count;
  }
  return { points, bar: [0, 0], off: [0, 0] };
}

export function rollDie() {
  const byte = new Uint8Array(1);
  do {
    crypto.getRandomValues(byte);
  } while (byte[0] >= 252);
  return byte[0] % 6 + 1;
}

export function openingRoll() {
  const openingDice = [];
  let dice;
  do {
    dice = [rollDie(), rollDie()];
    openingDice.push(dice);
  } while (dice[0] === dice[1]);
  return { player: dice[0] > dice[1] ? 0 : 1, dice, openingDice };
}

export function playTurn(board, player, dice, moves) {
  const turn = legalTurns(board, player, dice).find(sequence =>
    sequence.length === moves.length &&
    sequence.every(({ from, to }, index) =>
      from === moves[index].from && to === moves[index].to
    )
  );
  if (!turn) throw new Error('Illegal turn');
  return turn.length ? turn[turn.length - 1].board : board;
}


