import { accountRequest, readProfile, sessionToken } from './accounts.mjs';
export { MatchQueue } from './match-queue.mjs';
export { MatchRoom } from './match-room.mjs';
export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    const match = pathname.match(/^\/api\/rooms\/((?:[0-9a-f]{24}|[0-9]{6}))\/(create|join|state|turn|chat|rematch|preview|live|resign)$/);
    if (match || pathname === '/api/queue' || pathname === '/api/profile') {
      const androidOrigin = request.headers.get('Origin') === 'https://localhost';
      if (request.method === 'OPTIONS' && androidOrigin) {
        return new Response(null, { status: 204, headers: {
          'Access-Control-Allow-Origin': 'https://localhost',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, If-Match, Content-Type',
          'Vary': 'Origin'
        } });
      }
      const mustRegister = (pathname === '/api/queue' && request.method === 'POST') ||
        (match && ['create', 'join', 'rematch'].includes(match[2]) && request.method === 'POST');
      let result;
      if (pathname === '/api/profile') {
        result = await accountRequest(request, env.DB);
      } else if (mustRegister && !await readProfile(env.DB, sessionToken(request))) {
        result = Response.json({error:'registration required'}, {status:401});
      } else {
        const target = match ? env.ROOMS.getByName(match[1]) : env.QUEUE.getByName('quick-play');
        result = await target.fetch(request);
      }

      if (!androidOrigin || result.status === 101) return result;
      const response = new Response(result.body, result);
      response.headers.set('Access-Control-Allow-Origin', 'https://localhost');
      response.headers.append('Vary', 'Origin');
      return response;
    }
    if (pathname !== '/api/health') {
      return Response.json({ error: 'Not found' }, { status: 404 });
    }
    if (request.method !== 'GET') {
      return Response.json({ error: 'Method not allowed' }, {
        status: 405, headers: { Allow: 'GET' }
      });
    }
    try {
      await env.DB.prepare('SELECT id FROM players LIMIT 1').first();
      return Response.json({ status: 'ok' });
    } catch (error) {
      console.error('D1 health check failed', error);
      return Response.json({ status: 'unavailable' }, { status: 503 });
    }
  }
};













