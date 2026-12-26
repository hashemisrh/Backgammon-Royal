import { legalTurns } from './rules.mjs';
import { configureSound, playSound } from './sound.mjs';
const $ = id => document.getElementById(id);
configureSound($('sound'));
let code = new URL(location.href).searchParams.get('room') || '';
const hostedOrigin = 'https://reza-backgammon.hashemisrh-temp1.workers.dev';
const apiOrigin = globalThis.Capacitor?.isNativePlatform() ? hostedOrigin : '';
let token, state, selected, moves = [], saving = false;
let account, accountToken = localStorage.getItem('royal-account');
$('code').value = code;

async function request(action, payload) {
  const headers = { Authorization: 'Bearer ' + token };
  const options = { method: action === 'state' ? 'GET' : 'POST', headers };
  if (payload) options.body = JSON.stringify(payload);
  if (action === 'preview') headers['If-Match'] = String(payload.revision);
  if (action === 'turn') {
    headers['If-Match'] = String(state.revision);
    options.body = JSON.stringify({ moves });
  }
  const response = await fetch(apiOrigin + '/api/rooms/' + code + '/' + action, options);
  if (!response.ok) throw new Error('عملیات انجام نشد (' + response.status + ')');
  return response.json();
}

let serverTimeOffset = 0;
function accept(next) {
  if (state && next.revision < state.revision) return;
  if (Number.isFinite(next.serverNow)) serverTimeOffset = next.serverNow - Date.now();
  if (state && next.revision === state.revision) {
    state.turnDeadline = next.turnDeadline;
    if ((next.chat?.at ?? 0) >= (state.chat?.at ?? 0)) state.chat = next.chat;
    if (state.status === 'finished') state.rematch = next.rematch;
    if (next.preview?.player === 1 - state.seat &&
        next.preview.version > (state.preview?.version ?? 0)) {
      const shown = state.preview?.moves ?? [];
      const appended = shown.every(({from,to}, index) =>
        next.preview.moves[index]?.from === from && next.preview.moves[index]?.to === to);
      state.preview = next.preview;
      render();
      if (appended) animateOpponent({player: next.preview.player, moves: next.preview.moves.slice(shown.length)});
    } else {
      renderSocial();
    }
    return;
  }
  const replay = state && next.revision === state.revision + 1 &&
    next.lastTurn?.player === 1 - next.seat ? next.lastTurn : null;
  const alreadyShown = state?.preview?.moves.length ?? 0;
  state = next;
  selected = undefined;
  moves = [];
  render();
  if (replay) animateOpponent({ ...replay, moves: replay.moves.slice(alreadyShown) });
}

async function enter(action) {
  if (saving) return;
  saving = true;
  try {
    code = action === 'create'
      ? String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000)
      : $('code').value.trim().toLowerCase();
    if (!/^(?:[0-9a-f]{24}|[0-9]{6})$/.test(code)) throw new Error('کد میز معتبر نیست.');
    token = accountToken;
    const next = await request(action);
    localStorage.setItem('seat:' + code, token);
    history.replaceState(null, '', '/?room=' + code);
    accept(next);
    connectLive();
  } catch (error) { $('status').textContent = error.message; }
  finally { saving = false; }
}

function options() {
  if (state.status !== 'playing' || state.player !== state.seat) return [];
  return legalTurns(state.board, state.player, state.dice).filter(turn =>
    moves.every(({from,to}, i) => turn[i]?.from === from && turn[i]?.to === to));
}

function checkerPaths(turns) {
  if (selected === undefined) return [];
  const paths = [];
  for (const turn of turns) {
    const first = turn[moves.length];
    if (!first || first.from !== selected) continue;
    paths.push([first]);
    const second = turn[moves.length + 1];
    if (first.to !== 'off' && second?.from === first.to) paths.push([first, second]);
  }
  return paths;
}

function choose(point) {
  const next = options().map(turn => turn[moves.length]).filter(Boolean);
  const entries = next.filter(move => move.from === 'bar');
  if (point === 'bar' && new Set(entries.map(move => move.to)).size === 1) {
    selected = 'bar';
    return choose(entries[0].to);
  }
  const paths = checkerPaths(options()).filter(path => path.at(-1).to === point);
  const path = paths.find(candidate => candidate.length === 1) ?? paths[0];
  if (path) {
    moves.push(...path.map(({from,to}) => ({from,to})));
    sendPreview();
    playSound('checker');
    selected = undefined;
  } else {
    selected = next.some(move => move.from === point) ? point : undefined;
  }
  render();
}

let displayedRoll;
let rollTimer;
const patterns = [[], [4], [0,8], [0,4,8], [0,2,6,8], [0,2,4,6,8], [0,2,3,5,6,8]];

function renderDice() {
  const roll = state.dice && (state.status === 'finished' ? state.revision - 1 : state.revision);
  if (!state.dice || displayedRoll === roll) return;
  displayedRoll = roll;
  clearTimeout(rollTimer);
  const frames = state.status === 'playing' && state.openingDice?.length
    ? state.openingDice : [state.dice];
  const opening = frames === state.openingDice;
  const diceTray = $('dice');
  diceTray.classList.toggle('opening-dice', opening);
  if (opening) delete diceTray.dataset.side;
  else diceTray.dataset.side = state.player === 0 ? 'left' : 'right';
  function showRoll(index) {
    const dice = frames[index];
    if (state.status === 'playing') playSound('dice');
    const note = $('opening-roll-note');
    note.hidden = !opening;
    if (opening) note.textContent = dice[0] === dice[1]
      ? 'مساوی · تاس دوباره'
      : state.player === state.seat ? 'تاس بزرگ‌تر برای تو · تو شروع کن' : 'تاس بزرگ‌تر برای حریف · نوبت حریف';
    $('dice').replaceChildren(...dice.map((value, player) => {
    const die = document.createElement('span');
    die.className = 'die';
    die.setAttribute('role', 'img');
    die.setAttribute('aria-label', (opening ? (player === state.seat ? 'تاس تو: ' : 'تاس حریف: ') : 'تاس ') + value);
    for (let index = 0; index < 9; index++) {
      const pip = document.createElement('i');
      pip.className = patterns[value].includes(index) ? 'pip filled' : 'pip';
      die.append(pip);
    }
      return die;
    }));
    if (index + 1 < frames.length) rollTimer = setTimeout(() => showRoll(index + 1), 850);
  }
  showRoll(0);
}

function render() {
  $('lobby').hidden = true;
  $('game').hidden = false;
  document.body.classList.add('in-match');
  const menu = $('settings-menu');
  document.querySelector('.game-tools').append($('status'), menu);
  $('profile-open').hidden = true;
  const turns = options();
  const next = turns.map(turn => turn[moves.length]).filter(Boolean);
  const paths = checkerPaths(turns);
  const targets = paths.filter(path => path.length === 1).map(path => path[0].to);
  const combined = new Map(paths.filter(path => path.length === 2).map(([first, second]) =>
    [second.to, { sum: first.die + second.die, dice: [first.die, second.die] }]));
  const board = (moves.length ? turns[0]?.[moves.length - 1]?.board : null) || (state.player !== state.seat ? state.preview?.board : null) || state.board;
  $('status').textContent = state.status === 'waiting' ? 'منتظر بازیکن دوم' :
    state.status === 'finished' ? ((state.winner === state.seat ? 'برنده شدی' : 'حریف برنده شد') + ' · ' + (state.winPoints ?? 1) + ' امتیاز') :
    state.player === state.seat ? 'نوبت توست' : 'نوبت حریف';
  const leaveLabel = state.status === 'playing' ? 'خروج از بازی' : 'بازگشت به لابی';
  $('leave').setAttribute('aria-label', leaveLabel);
  $('leave').title = leaveLabel;
  renderDice(); renderSocial(); renderPlayers(); updateTurnClock();
  $('board').replaceChildren();
  for (const player of [0, 1]) {
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.className = 'board-bar';
    bar.style.gridRow = String(player + 1);
    const count = board.bar[player];
    bar.classList.toggle('has-checkers', count > 0);
    bar.classList.toggle('active', player === state.seat && selected === 'bar');
    bar.disabled = player !== state.seat || !next.some(step => step.from === 'bar');
    bar.setAttribute('aria-label', (player === state.seat ? 'مهرهٔ زده‌شدهٔ تو: ' : 'مهرهٔ زده‌شدهٔ حریف: ') + count);
    bar.onclick = () => choose('bar');
    if (count) {
      const checker = document.createElement('span');
      checker.className = 'piece' + (player ? ' dark' : '');
      checker.textContent = count > 1 ? count.toLocaleString('fa') : '';
      bar.append(checker);
    }
    $('board').append(bar);
  }
  const order = [12,13,14,15,16,17,18,19,20,21,22,23,11,10,9,8,7,6,5,4,3,2,1,0];
  for (const [index, point] of order.entries()) {
    const cell = document.createElement('button');
    cell.className = 'point' + (index >= 12 ? ' bottom' : '');
    cell.style.gridRow = index < 12 ? '1' : '2';
    cell.style.gridColumn = (index % 12) + (index % 12 < 6 ? 1 : 2);
    cell.dataset.point = point;
    cell.setAttribute('aria-label', 'خانه ' + (point + 1));
    cell.classList.toggle('active', selected === point);
    cell.classList.toggle('target', targets.includes(point));
    const combination = combined.get(point);
    cell.classList.toggle('target-two', Boolean(combination));
    if (combination) {
      const number = value => value.toLocaleString('fa');
      cell.dataset.sum = number(combination.sum);
      const hint = combination.dice.map(number).join(' + ') + ' = ' + number(combination.sum);
      cell.title = 'حرکت ترکیبی: ' + hint;
      cell.setAttribute('aria-label', 'خانه ' + number(point + 1) + '، حرکت ترکیبی ' + hint);
    }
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


  $('off').disabled = !targets.includes('off') && !combined.has('off');
  $('off').classList.toggle('target-two', combined.has('off'));
  $('reset').disabled = !moves.length;
  $('turn').disabled = !turns.some(turn => turn.length === moves.length);
}
$('create').onclick = () => { void mobileGameFullscreen(); return enter('create'); };
$('join').onclick = () => { void mobileGameFullscreen(); return enter('join'); };

$('off').onclick = () => choose('off');
$('reset').onclick = () => { moves.pop(); selected = undefined; sendPreview(); render(); };
$('share').onclick = async () => {
  try { await navigator.clipboard.writeText((apiOrigin || location.origin) + '/?room=' + code); $('status').textContent = 'لینک دعوت کپی شد'; }
  catch { $('status').textContent = location.href; }
};
$('turn').onclick = async () => {
  if (saving) return;
  saving = true;
  try { await previews; accept(await request('turn')); }
  catch (error) { $('status').textContent = error.message; }
  finally { saving = false; }
};
async function refresh() {
  try { if (state && state.status !== 'finished' && !saving) accept(await request('state')); }
  catch { $('status').textContent = 'در حال تلاش برای اتصال دوباره…'; }
  finally { setTimeout(refresh, 3000); }
}

refresh();



let queueToken;
let queueTimer;
async function queueRequest(method) {
  const response = await fetch(apiOrigin + '/api/queue', {
    method, headers: { Authorization: 'Bearer ' + queueToken }
  });
  if (!response.ok) throw new Error('ارتباط با صف برقرار نشد.');
  return response.json();
}
function stopQueue() {
  clearTimeout(queueTimer);
  queueToken = undefined;
  $('quick').textContent = 'بازی سریع';
  $('quick').disabled = false;
  $('create').disabled = $('join').disabled = false;
}
async function findOpponent(method) {
  $('quick').disabled = true;
  try {
    const result = await queueRequest(method);
    if (result.room) {
      localStorage.setItem('seat:' + result.room, queueToken);
      $('code').value = result.room;
      stopQueue();
      await enter('join');
    } else if (result.cancelled) {
      stopQueue();
      $('status').textContent = 'جست‌وجو لغو شد.';
    } else {
      $('status').textContent = 'در انتظار حریف…';
      $('quick').disabled = false;
      queueTimer = setTimeout(() => findOpponent('POST'), 2500);
    }
  } catch (error) {
    stopQueue();
    $('status').textContent = error.message;
  }
}
$('quick').onclick = () => {
  if (queueToken) {
    clearTimeout(queueTimer);
    return findOpponent('DELETE');
  }
  void mobileGameFullscreen();
  queueToken = accountToken;
  $('quick').textContent = 'لغو جست‌وجو';
  $('create').disabled = $('join').disabled = true;
  return findOpponent('POST');
};











let chatHideTimer;
function renderSocial() {
  const messages = ['لطفاً سریع‌تر', 'کارت خوب بود', 'دوباره بازی کنیم؟'];
  clearTimeout(chatHideTimer);
  const remaining = state.chat ? Math.min(3000, state.chat.at + 3000 - Date.now()) : 0;
  $('chat-feed').hidden = remaining <= 0;
  if (remaining > 0) chatHideTimer = setTimeout(() => { $('chat-feed').hidden = true; }, remaining);
  if (state.chat) $('chat-feed').textContent =
    (state.chat.player === state.seat ? 'تو: ' : 'حریف: ') + messages[state.chat.message];
  $('result').hidden = state.status !== 'finished';
  if (state.status !== 'finished') return;
  const resigned = state.finishReason === 'resigned';
  $('result-ok').hidden = !resigned;
  $('rematch').hidden = resigned;
  $('result-score').textContent = (state.winner === state.seat ? 'برد' : 'باخت') +
    ' · ' + (state.winPoints ?? 1).toLocaleString('fa') + ' امتیاز برای برنده' +
    (resigned ? (state.winner === state.seat ? ' · حریف از بازی خارج شد' : ' · از بازی خارج شدی') :
      state.finishReason === 'timeout' ? (state.winner === state.seat ? ' · وقت حریف تمام شد' : ' · وقت تو تمام شد') : '');
  $('rematch').disabled = Boolean(state.rematch?.[state.seat]);
  $('rematch').textContent = state.rematch?.[state.seat] ? 'در انتظار موافقت حریف' :
    state.rematch?.[1 - state.seat] ? 'قبول بازی مجدد' : 'درخواست بازی مجدد';
}
async function sendRoomAction(action, payload) {
  try { accept(await request(action, payload)); }
  catch (error) { $('status').textContent = error.message; }
}
for (const button of document.querySelectorAll('[data-chat]')) {
  button.onclick = () => {
    button.closest('details').open = false;
    sendRoomAction('chat', { message: Number(button.dataset.chat) });
  };
}
$('rematch').onclick = () => sendRoomAction('rematch');

function animateOpponent(turn) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const points = [...$('board').querySelectorAll('[data-point]')];
  const bars = [...$('board').querySelectorAll('.board-bar')];
  function center(point) {
    const element = typeof point === 'number'
      ? points.find(cell => Number(cell.dataset.point) === point)
      : bars[turn.player];
    const box = element?.getBoundingClientRect();
    if (box) return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }
  turn.moves.forEach(({from,to}, index) => {
    setTimeout(() => {
      const start = center(from);
      const end = center(to);
      if (!start || !end) return;
      const piece = document.createElement('span');
      piece.className = 'piece opponent-move' + (turn.player ? ' dark' : '');
      piece.style.left = start.x + 'px';
      piece.style.top = start.y + 'px';
      document.body.append(piece);
      const flight = piece.animate([
        { translate: '0 0' },
        { translate: (end.x - start.x) + 'px ' + (end.y - start.y) + 'px' }
      ], {duration: 300, easing: 'ease-in-out'});
      flight.onfinish = () => piece.remove();
    }, index * 310);
  });
}










let previews = Promise.resolve();
let liveSocket;
function sendPreview() {
  const payload = { revision: state.revision, moves: [...moves] };
  previews = previews.then(() => request('preview', payload)).catch(() => {});
}
function connectLive() {
  if (liveSocket) liveSocket.close();
  const url = new URL((apiOrigin || location.origin) + '/api/rooms/' + code + '/live');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  liveSocket = new WebSocket(url, token);
  liveSocket.onmessage = async () => {
    try { accept(await request('state')); } catch { /* Polling retries the update. */ }
  };
}


$('result-ok').onclick = () => location.assign('/');
$('leave').onclick = async () => {
  if (state?.finishReason === 'resigned') return;
  if (saving || !state) return;
  if (state.status === 'playing') {
    if (!confirm('اگر خارج شوی، برد برای حریف ثبت می‌شود. از بازی خارج می‌شوی؟')) return;
    saving = true;
    try {
      await previews;
      accept(await request('resign'));
      return;
    } catch (error) {
      $('status').textContent = error.message;
      return;
    } finally {
      saving = false;
    }
  }
  location.assign('/');
};







const medals = {
  wood: 'چوبی', bronze: 'برنز', silver: 'نقره',
  gold: 'طلا', 'gold-star': 'ستارهٔ طلایی'
};

function medalIcon(tier = 'wood') {
  const icon = document.createElement('span');
  icon.className = 'royal-medal medal-' + tier;
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', 'مدال ' + medals[tier]);
  icon.title = 'مدال ' + medals[tier];
  return icon;
}

function renderPlayers() {
  for (const [seat, id] of ['player-left', 'player-right'].entries()) {
    const player = state.profiles?.[seat];
    const card = $(id);
    const photo = document.createElement('img');
    photo.alt = '';
    photo.src = player?.avatar || '/royal-icon.svg';
    const name = document.createElement('strong');
    name.textContent = player?.name || (seat === state.seat ? 'تو' : 'حریف');
    const medal = medalIcon(player?.medal);
    const checker = document.createElement('span');
    checker.className = 'piece' + (seat ? ' dark' : '');
    const clock = document.createElement('span');
    clock.className = 'turn-clock';
    clock.dataset.clockSeat = seat;
    clock.hidden = true;
    card.replaceChildren(photo, name, medal, checker, clock);
  }
}

function showProfile(open) {
  $('profile-panel').hidden = !open;
  $('lobby').hidden = open || !account;
  $('profile-open').hidden = open || !account;
  $('profile-title').textContent = account ? 'پروفایل بازیکن' : 'ثبت‌نام بازیکن';
  $('profile-close').hidden = !account;
  $('profile-name').value = account?.name ?? '';
  $('profile-email').value = account?.email ?? '';
  $('profile-photo').required = !account;
  $('profile-stats').textContent = account ? [
    account.verified ? 'ایمیل تأییدشده' : 'ایمیل تأییدنشده',
    account.games.toLocaleString('fa') + ' بازی',
    account.wins.toLocaleString('fa') + ' برد',
    'مدال ' + (medals[account.medal] || medals.wood)
  ].join(' · ') : 'برای ورود به بازی، پروفایل بساز.';
  if (account) $('profile-stats').prepend(medalIcon(account.medal), ' ');
}

async function profileRequest(method, payload) {
  const headers = accountToken ? { Authorization: 'Bearer ' + accountToken } : {};
  const response = await fetch(apiOrigin + '/api/profile', {
    method, headers, body: payload && JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error === 'email already registered'
    ? 'این ایمیل قبلاً ثبت شده است.' : 'دسترسی به پروفایل برقرار نشد.');
  return result;
}

async function avatarData(file) {
  const image = await createImageBitmap(file);
  const size = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 144;
  canvas.getContext('2d').drawImage(image, (image.width-size)/2, (image.height-size)/2, size, size, 0, 0, 144, 144);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.84);
}

$('profile-open').onclick = () => {
  $('settings-menu').open = false;
  showProfile(true);
};
$('profile-close').onclick = () => showProfile(false);
$('profile-form').onsubmit = async event => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const file = $('profile-photo').files[0];
    const result = await profileRequest(account ? 'PATCH' : 'POST', {
      name: $('profile-name').value, email: $('profile-email').value,
      avatar: file ? await avatarData(file) : account?.avatar
    });
    if (result.token) {
      accountToken = result.token;
      localStorage.setItem('royal-account', accountToken);
    }
    account = result.profile;
    showProfile(false);
    if (code) await enter('join');
  } catch (error) {
    $('status').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};

async function initializeProfile() {
  const notice = sessionStorage.getItem('royal-notice');
  if (notice) {
    sessionStorage.removeItem('royal-notice');
    $('notice').textContent = notice;
    $('notice').hidden = false;
  }
  if (accountToken) {
    try { account = (await profileRequest('GET')).profile; }
    catch (error) { $('status').textContent = error.message; }
  }
  showProfile(!account);
  if (account && code && localStorage.getItem('seat:' + code)) await enter('join');
}
initializeProfile();




















document.addEventListener('click', () => { void mobileGameFullscreen(); }, {capture:true, once:true});

const fullscreen = $('fullscreen');
if (document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function') {
  function updateFullscreenButton() {
    const active = Boolean(document.fullscreenElement);
    const label = active ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه';
    fullscreen.textContent = active ? '⤢' : '⛶';
    fullscreen.title = label;
    fullscreen.setAttribute('aria-label', label);
    fullscreen.setAttribute('aria-pressed', String(active));
  }
  fullscreen.hidden = false;
  updateFullscreenButton();
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({navigationUI:'hide'});
    } catch {
      $('status').textContent = 'مرورگر اجازهٔ نمایش تمام‌صفحه را نداد.';
    }
  };
}


let enteringFullscreen = false;
async function mobileGameFullscreen() {
  if (enteringFullscreen || apiOrigin || !matchMedia('(pointer: coarse)').matches ||
      !document.fullscreenEnabled || document.fullscreenElement) return;
  enteringFullscreen = true;
  try {
    await document.documentElement.requestFullscreen({navigationUI:'hide'});
    await screen.orientation?.lock?.('landscape');
  } catch {
    // The browser may refuse fullscreen or orientation locking.
  } finally {
    enteringFullscreen = false;
  }
}



const installWeb = $('install-web');
let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  installWeb.hidden = false;
});
installWeb.onclick = async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  installWeb.hidden = true;
  try { await prompt.prompt(); }
  catch { $('status').textContent = 'از منوی کروم گزینهٔ نصب برنامه را انتخاب کن.'; }
};
window.addEventListener('appinstalled', () => { installWeb.hidden = true; });



function updateTurnClock() {
  if (!state) return;
  const seconds = state.turnDeadline
    ? Math.max(0, Math.min(90, Math.ceil((state.turnDeadline - Date.now() - serverTimeOffset) / 1000)))
    : 0;
  for (const clock of document.querySelectorAll('[data-clock-seat]')) {
    clock.hidden = state.status !== 'playing' || !state.turnDeadline ||
      Number(clock.dataset.clockSeat) !== state.player;
    if (clock.hidden) continue;
    const value = seconds.toLocaleString('fa');
    if (clock.textContent !== value) {
      clock.textContent = value;
      clock.setAttribute('aria-label', value + ' ثانیه تا پایان نوبت');
      clock.setAttribute('role', 'timer');
    }
    clock.classList.toggle('urgent', seconds <= 10);
    clock.style.setProperty('--time-left', (seconds / 90 * 100) + '%');
  }
}
setInterval(updateTurnClock, 250);
