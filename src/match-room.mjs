import { legalTurns } from '../public/rules.mjs';
import { readProfile } from './accounts.mjs';
import { DurableObject } from 'cloudflare:workers';
import { openingBoard, openingRoll, playTurn, rollDie } from './game.mjs';

const TURN_TIME_MS = 90_000;

async function startTurn(txn, state) {
  state.turnDeadline = Date.now() + TURN_TIME_MS;
  await txn.setAlarm(state.turnDeadline);
}

async function expireTurn(txn, state) {
  if (state?.status !== 'playing' || !state.turnDeadline || Date.now() < state.turnDeadline) {
    return false;
  }
  state.status = 'finished';
  state.winner = 1 - state.player;
  state.winPoints = 1;
  state.finishReason = 'timeout';
  state.revision++;
  delete state.turnDeadline;
  delete state.preview;
  delete state.lastTurn;
  delete state.openingDice;
  await txn.put('match', state);
  return true;
}

export class MatchRoom extends DurableObject {
  async fetch(request) {
    const action = new URL(request.url).pathname.split('/').pop();
    if (action === 'live') return this.connect(request);
    const method = action === 'state' ? 'GET' : 'POST';
    if (request.method !== method) return Response.json({ error: 'method' }, { status: 405 });
    let moves, message;
    if (action === 'chat') {
      message = (await request.json().catch(() => null))?.message;
      if (!Number.isInteger(message) || message < 0 || message > 2) {
        return Response.json({ error: 'invalid message' }, { status: 400 });
      }
    }
    if (action === 'turn' || action === 'preview') {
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

    const profile = ['create', 'join', 'rematch'].includes(action) && this.env?.DB
      ? await readProfile(this.env.DB, token) : null;
    let completed, timedOut = false;
    const response = await this.ctx.storage.transaction(async txn => {
      let state = await txn.get('match');
      if (action === 'create') {
        if (state) return Response.json({ error: 'room exists' }, { status: 409 });
        state = { seats: [token], profiles: [publicProfile(profile)], board: openingBoard(), status: 'waiting', revision: 0 };
        await txn.put('match', state);
        return roomView(state, 0);
      }
      if (!state) return Response.json({ error: 'room missing' }, { status: 404 });
      let player = state.seats.indexOf(token);
      if (action === 'join' && player === -1) {
        if (state.seats.length === 2) return Response.json({ error: 'room full' }, { status: 409 });
        player = 1;
        state.seats.push(token);
        state.profiles ??= [null];
        state.profiles[1] = publicProfile(profile);
        Object.assign(state, openingRoll(), { status: 'playing', revision: 1 });
        await startTurn(txn, state);
        await txn.put('match', state);
      }
      if (player === -1) return Response.json({ error: 'forbidden' }, { status: 403 });
      if (await expireTurn(txn, state)) {
        completed = state;
        timedOut = true;
        await txn.deleteAlarm();
        return roomView(state, player);
      }
      if (state.status === 'playing' && !state.turnDeadline) {
        await startTurn(txn, state);
        await txn.put('match', state);
      }
      if (action === 'preview') {
        if (state.status !== 'playing' || state.player !== player ||
            request.headers.get('If-Match') !== String(state.revision)) {
          return Response.json({ error: 'turn conflict' }, {status: 409});
        }
        const path = legalTurns(state.board, player, state.dice).find(turn =>
          moves.length <= turn.length && moves.every(({from,to}, i) =>
            from === turn[i].from && to === turn[i].to));
        if (!path) return Response.json({error: 'illegal preview'}, {status: 422});
        state.preview = { player, version: (state.preview?.version ?? 0) + 1,
          board: moves.length ? path[moves.length - 1].board : state.board,
          moves: moves.map(({from,to}) => ({from,to})) };
        await txn.put('match', state);
        return roomView(state, player);
      }
      if (action === 'chat') {
        const now = Date.now();
        const last = state.chatLast ?? [0, 0];
        if (now - last[player] < 3000) return Response.json({error: 'slow down'}, {status: 429});
        last[player] = now;
        state.chatLast = last;
        state.chat = { player, message, at: now };
        await txn.put('match', state);
      }
      if (action === 'resign') {
        if (state.status !== 'playing') return roomView(state, player);
        const winner = 1 - player;
        state.status = 'finished';
        state.winner = winner;
        state.winPoints = state.board.off[winner] > 0 && state.board.off[player] === 0 ? 2 : 1;
        state.finishReason = 'resigned';
        delete state.turnDeadline;
        await txn.deleteAlarm();
        state.revision++;
        delete state.preview;
        delete state.lastTurn;
        await txn.put('match', state);
      }
      if (action === 'rematch') {
        if (state.status !== 'finished') return Response.json({error: 'not finished'}, {status: 409});
        const votes = state.rematch ?? [false, false];
        votes[player] = true;
        state.rematch = votes;
        if (votes.every(Boolean)) {
          Object.assign(state, openingRoll(), {
            board: openingBoard(), status: 'playing', revision: state.revision + 1,
            rematch: [false, false]
          });
          delete state.winner;
          delete state.winPoints;
          delete state.finishReason;
          delete state.lastTurn;
          await startTurn(txn, state);
        }
        await txn.put('match', state);
      }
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
        delete state.preview;
        state.revision++;
        delete state.openingDice;
        state.lastTurn = { player, moves: moves.map(({from,to}) => ({from,to})) };
        if (state.board.off[player] === 15) {
          state.status = 'finished';
          state.winner = player;
          state.winPoints = state.board.off[1 - player] === 0 ? 2 : 1;
          delete state.turnDeadline;
          await txn.deleteAlarm();
        } else {
          state.player = 1 - player;
          state.dice = [rollDie(), rollDie()];
          await startTurn(txn, state);
        }
        await txn.put('match', state);
      }
      if (state.status === 'finished') completed = state;
      return roomView(state, player);
    });
    if (completed) await this.recordResult(completed);
    if (response.ok && (action !== 'state' || timedOut)) this.broadcastUpdate();
    return response;
  }

  async alarm() {
    const completed = await this.ctx.storage.transaction(async txn => {
      const state = await txn.get('match');
      if (await expireTurn(txn, state)) return state;
      if (state?.status === 'playing' && state.turnDeadline) await txn.setAlarm(state.turnDeadline);
      if (state?.finishReason === 'timeout') return state;
      return null;
    });
    if (completed) {
      this.broadcastUpdate();
      await this.recordResult(completed);
    }
  }

  async recordResult(completed) {
    if (this.env?.DB) {
      const winner = completed.profiles?.[completed.winner]?.id;
      const loser = completed.profiles?.[1 - completed.winner]?.id;
      if (winner && loser) {
        await this.env.DB.prepare('INSERT OR IGNORE INTO match_results (id, winner_id, loser_id, points) VALUES (?, ?, ?, ?)')
          .bind(this.ctx.id.toString() + ':' + completed.revision, winner, loser, completed.winPoints).run();
      }
    }
  }

  broadcastUpdate() {
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send('update'); } catch { socket.close(); }
    }
  }

  async connect(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, {status: 426});
    }
    const token = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(p => p.trim())
      .find(p => /^[0-9a-f-]{36}$/.test(p));
    const state = await this.ctx.storage.get('match');
    if (!token || !state?.seats.includes(token)) return new Response(null, {status: 403});
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, {status: 101, webSocket: pair[0],
      headers: {'Sec-WebSocket-Protocol': token} });
  }
}

function roomView({ seats, ...state }, seat) {
  return Response.json({ ...state, seat, serverNow: Date.now() }, { headers: { 'Cache-Control': 'no-store' } });
}





















function publicProfile(profile) {
  if (!profile) return null;
  const {id, name, avatar, medal} = profile;
  return {id, name, avatar, medal};
}


