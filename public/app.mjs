import { legalTurns } from './rules.mjs';
import { configureSound, playSound } from './sound.mjs';
const $ = id => document.getElementById(id);
configureSound($('sound'));
let code = new URL(location.href).searchParams.get('room') || '';
const hostedOrigin = 'https://reza-backgammon.hashemisrh-temp1.workers.dev';
const apiOrigin = globalThis.Capacitor?.isNativePlatform() ? hostedOrigin : '';
let token, state, selected, moves = [], saving = false;
$('code').value = code;

async function request(action) {
  const headers = { Authorization: 'Bearer ' + token };
  const options = { method: action === 'state' ? 'GET' : 'POST', headers };
  if (action === 'turn') {
    headers['If-Match'] = String(state.revision);
    options.body = JSON.stringify({ moves });
  }
  const response = await fetch(apiOrigin + '/api/rooms/' + code + '/' + action, options);
  if (!response.ok) throw new Error('عملیات انجام نشد (' + response.status + ')');
  return response.json();
}

function accept(next) {
  if (state && next.revision < state.revision) return;
  if (state && next.revision === state.revision) return;
  state = next;
  selected = undefined;
  moves = [];
  render();
}

async function enter(action) {
  if (saving) return;
  saving = true;
  try {
    code = action === 'create'
      ? Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('')
      : $('code').value.trim().toLowerCase();
    if (!/^[0-9a-f]{24}$/.test(code)) throw new Error('کد میز معتبر نیست.');
    token = localStorage.getItem('seat:' + code) || crypto.randomUUID();
    const next = await request(action);
    localStorage.setItem('seat:' + code, token);
    history.replaceState(null, '', '/?room=' + code);
    accept(next);
  } catch (error) { $('status').textContent = error.message; }
  finally { saving = false; }
}

function options() {
  if (state.status !== 'playing' || state.player !== state.seat) return [];
  return legalTurns(state.board, state.player, state.dice).filter(turn =>
    moves.every(({from,to}, i) => turn[i]?.from === from && turn[i]?.to === to));
}

function choose(point) {
  const next = options().map(turn => turn[moves.length]).filter(Boolean);
  const step = next.find(move => move.from === selected && move.to === point);
  if (step) {
    moves.push({ from: step.from, to: step.to });
    playSound('checker');
    selected = undefined;
  } else {
    selected = next.some(move => move.from === point) ? point : undefined;
  }
  render();
}

let displayedRoll;
const patterns = [[], [4], [0,8], [0,4,8], [0,2,6,8], [0,2,4,6,8], [0,2,3,5,6,8]];

function renderDice() {
  const roll = state.dice && (state.status === 'finished' ? state.revision - 1 : state.revision);
  if (!state.dice || displayedRoll === roll) return;
  displayedRoll = roll;
  if (state.status === 'playing') playSound('dice');
  $('dice').replaceChildren(...state.dice.map(value => {
    const die = document.createElement('span');
    die.className = 'die';
    die.setAttribute('role', 'img');
    die.setAttribute('aria-label', 'تاس ' + value);
    for (let index = 0; index < 9; index++) {
      const pip = document.createElement('i');
      pip.className = patterns[value].includes(index) ? 'pip filled' : 'pip';
      die.append(pip);
    }
    return die;
  }));
}

function render() {
  $('lobby').hidden = true;
  $('game').hidden = false;
  const turns = options();
  const next = turns.map(turn => turn[moves.length]).filter(Boolean);
  const targets = next.filter(move => move.from === selected).map(move => move.to);
  const board = (moves.length ? turns[0]?.[moves.length - 1]?.board : null) || state.board;
  $('status').textContent = state.status === 'waiting' ? 'منتظر بازیکن دوم' :
    state.status === 'finished' ? (state.winner === state.seat ? 'برنده شدی' : 'حریف برنده شد') :
    state.player === state.seat ? 'نوبت توست' : 'نوبت حریف';
  renderDice();
  $('board').replaceChildren();
  const order = [12,13,14,15,16,17,18,19,20,21,22,23,11,10,9,8,7,6,5,4,3,2,1,0];
  for (const [index, point] of order.entries()) {
    const cell = document.createElement('button');
    cell.className = 'point' + (index >= 12 ? ' bottom' : '');
    cell.style.gridRow = index < 12 ? '1' : '2';
    cell.style.gridColumn = (index % 12) + (index % 12 < 6 ? 1 : 2);
    cell.setAttribute('aria-label', 'خانه ' + (point + 1));
    cell.classList.toggle('active', selected === point);
    cell.classList.toggle('target', targets.includes(point));
    cell.onclick = () => choose(point);
    const count = Math.abs(board.points[point]);
    for (let i = 0; i < Math.min(count, 5); i++) {
      const piece = document.createElement('span');
      piece.className = board.points[point] < 0 ? 'piece dark' : 'piece';
      if (i === 4 && count > 5) piece.textContent = count;
      cell.append(piece);
    }
    $('board').append(cell);
  }
  $('bar').textContent = 'مهرهٔ زده‌شده · ' + board.bar[state.seat];
  $('bar').disabled = !next.some(move => move.from === 'bar');
  $('off').disabled = !targets.includes('off');
  $('reset').disabled = !moves.length;
  $('turn').disabled = !turns.some(turn => turn.length === moves.length);
}
$('create').onclick = () => enter('create');
$('join').onclick = () => enter('join');
$('bar').onclick = () => choose('bar');
$('off').onclick = () => choose('off');
$('reset').onclick = () => { moves = []; selected = undefined; render(); };
$('share').onclick = async () => {
  try { await navigator.clipboard.writeText((apiOrigin || location.origin) + '/?room=' + code); $('status').textContent = 'لینک دعوت کپی شد'; }
  catch { $('status').textContent = location.href; }
};
$('turn').onclick = async () => {
  if (saving) return;
  saving = true;
  try { accept(await request('turn')); }
  catch (error) { $('status').textContent = error.message; }
  finally { saving = false; }
};
async function refresh() {
  try { if (state && state.status !== 'finished' && !saving) accept(await request('state')); }
  catch { $('status').textContent = 'در حال تلاش برای اتصال دوباره…'; }
  finally { setTimeout(refresh, 3000); }
}
if (code && localStorage.getItem('seat:' + code)) enter('join');
refresh();



