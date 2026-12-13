function movesForDie(board, player, die) {
  const sign = player === 0 ? 1 : -1;
  const owns = point => board.points[point] * sign > 0;
  const home = point => player === 0 ? point >= 18 : point <= 5;
  const sources = board.bar[player] ? ['bar'] : Array.from(board.points.keys()).filter(owns);
  const canBearOff = !board.bar[player] && sources.every(home);
  const moves = [];

  for (const from of sources) {
    const target = from === 'bar'
      ? (player === 0 ? die - 1 : 24 - die)
      : from + sign * die;
    const bearingOff = target < 0 || target >= 24;
    if (bearingOff) {
      if (!canBearOff) continue;
      const exact = target === (player === 0 ? 24 : -1);
      if (!exact && sources.some(point => (from - point) * sign > 0)) continue;
    } else if (board.points[target] * sign < -1) {
      continue;
    }

    const next = {
      points: [...board.points], bar: [...board.bar], off: [...board.off]
    };
    if (from === 'bar') next.bar[player]--;
    else next.points[from] -= sign;

    if (bearingOff) {
      next.off[player]++;
    } else {
      if (next.points[target] === -sign) {
        next.points[target] = 0;
        next.bar[1 - player]++;
      }
      next.points[target] += sign;
    }
    moves.push({ from, to: bearingOff ? 'off' : target, die, board: next });
  }
  return moves;
}

function sequences(board, player, remaining) {
  const turns = [];
  for (const die of new Set(remaining)) {
    const rest = [...remaining];
    rest.splice(rest.indexOf(die), 1);
    for (const move of movesForDie(board, player, die)) {
      for (const tail of sequences(move.board, player, rest)) {
        turns.push([move, ...tail]);
      }
    }
  }
  return turns.length ? turns : [[]];
}

export function legalTurns(board, player, dice) {
  const [first, second] = dice;
  const turns = sequences(board, player, first === second ? Array(4).fill(first) : dice);
  const longest = Math.max(...turns.map(turn => turn.length));
  const complete = turns.filter(turn => turn.length === longest);
  if (longest !== 1 || first === second) return complete;
  const highest = Math.max(...complete.map(turn => turn[0].die));
  return complete.filter(turn => turn[0].die === highest);
}
