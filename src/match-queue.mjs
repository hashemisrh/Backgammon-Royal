import { DurableObject } from 'cloudflare:workers';

export class MatchQueue extends DurableObject {
  async fetch(request) {
    const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f-]{36})$/)?.[1];
    if (!token) return Response.json({ error: 'missing token' }, { status: 401 });
    if (!['POST', 'DELETE'].includes(request.method)) return new Response(null, { status: 405 });
    return this.ctx.blockConcurrencyWhile(async () => {
      const key = 'result:' + token;
      const result = await this.ctx.storage.get(key);
      if (result && result.expires > Date.now()) return Response.json({ room: result.room });
      if (result) await this.ctx.storage.delete(key);
      const waiting = await this.ctx.storage.get('waiting');
      if (request.method === 'DELETE') {
        if (waiting?.token === token) await this.ctx.storage.delete('waiting');
        return Response.json({ cancelled: true });
      }
      const expires = Date.now() + 30_000;
      if (!waiting || waiting.expires <= Date.now() || waiting.token === token) {
        await this.ctx.storage.put('waiting', { token, expires });
        return Response.json({ waiting: true });
      }
      const room = crypto.randomUUID().replaceAll('-', '').slice(0, 24);
      const stub = this.env.ROOMS.getByName(room);
      for (const [action, seat] of [['create', waiting.token], ['join', token]]) {
        const response = await stub.fetch('https://room.internal/' + action, {
          method: 'POST', headers: { Authorization: 'Bearer ' + seat }
        });
        if (!response.ok) return Response.json({ error: 'room setup failed' }, { status: 503 });
      }
      const match = { room, expires: Date.now() + 120_000 };
      await this.ctx.storage.transaction(async txn => {
        await txn.put(key, match);
        await txn.put('result:' + waiting.token, match);
        await txn.delete('waiting');
      });
      return Response.json({ room });
    });
  }
}
