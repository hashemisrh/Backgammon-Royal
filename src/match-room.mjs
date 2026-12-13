import { DurableObject } from 'cloudflare:workers';
import { openingBoard, openingRoll, playTurn, rollDie } from './game.mjs';

export class MatchRoom extends DurableObject {
  async fetch(request) {
    const action = new URL(request.url).pathname.split('/').pop();
    const method = action === 'state' ? 'GET' : 'POST';
    if (request.method !== method) return Response.json({ error: 'method' }, { status: 405 });
    let moves;
    if (action === 'turn') {
      try {
        ({ moves } = await request.json());
        if (!Array.isArray(moves) || moves.length > 4 ||
            moves.some(move => !move || typeof move !== 'object')) throw new Error();
      } catch {
        return Response.json({ error: 'invalid moves' }, { status: 400 });
      }
    }
    const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f-]{36})$/)?.[1];
    if (!token) return Response.json({ error: 'missing token' }, { status: 401 });

    return this.ctx.storage.transaction(async txn => {
      let state = await txn.get('match');
      if (action === 'create') {
        if (state) return Response.json({ error: 'room exists' }, { status: 409 });
        state = { seats: [token], board: openingBoard(), status: 'waiting', revision: 0 };
        await txn.put('match', state);
        return roomView(state, 0);
      }
      if (!state) return Response.json({ error: 'room missing' }, { status: 404 });
      let player = state.seats.indexOf(token);
      if (action === 'join' && player === -1) {
        if (state.seats.length === 2) return Response.json({ error: 'room full' }, { status: 409 });
        player = 1;
        state.seats.push(token);
        Object.assign(state, openingRoll(), { status: 'playing', revision: 1 });
        await txn.put('match', state);
      }
      if (player === -1) return Response.json({ error: 'forbidden' }, { status: 403 });
      if (action === 'turn') {
        if (state.status !== 'playing' || state.player !== player ||
            request.headers.get('If-Match') !== String(state.revision)) {
          return Response.json({ error: 'turn conflict' }, { status: 409 });
        }
        try {
          state.board = playTurn(state.board, player, state.dice, moves);
        } catch {
          return Response.json({ error: 'illegal turn' }, { status: 422 });
        }
        state.revision++;
        if (state.board.off[player] === 15) {
          state.status = 'finished';
          state.winner = player;
        } else {
          state.player = 1 - player;
          state.dice = [rollDie(), rollDie()];
        }
        await txn.put('match', state);
      }
      return roomView(state, player);
    });
  }
}

function roomView({ seats, ...state }, seat) {
  return Response.json({ ...state, seat }, { headers: { 'Cache-Control': 'no-store' } });
}
