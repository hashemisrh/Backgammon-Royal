let context;
let muted = localStorage.getItem('muted') === 'true';

export function unlockSound() {
  if (muted) return;
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) return;
  context ||= new Audio();
  if (context.state === 'suspended') context.resume().catch(() => {});
}

export function configureSound(button) {
  function update() {
    const label = muted ? 'فعال کردن صدا' : 'بی‌صدا کردن';
    button.textContent = muted ? '🔇' : '🔊';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String(muted));
  }
  update();
  button.addEventListener('click', () => {
    muted = !muted;
    localStorage.setItem('muted', String(muted));
    update();
    unlockSound();
  });
  document.addEventListener('pointerdown', unlockSound);
  document.addEventListener('keydown', unlockSound);
}

export function playSound(kind) {
  if (muted || context?.state !== 'running') return;
  const impacts = kind === 'dice' ? [0, .08, .17, .27, .38] : [0];
  for (const [index, delay] of impacts.entries()) {
    const start = context.currentTime + delay;
    const duration = kind === 'dice' ? .045 : .085;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = i / context.sampleRate;
      samples[i] = (.46 * (Math.random() * 2 - 1) + .54 * Math.sin(t * Math.PI * 2 * (290 - index * 24))) *
        Math.exp(-5 * t / duration);
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    gain.gain.value = kind === 'dice' ? .27 : .32;
    source.buffer = buffer;
    source.connect(gain).connect(context.destination);
    source.start(start);
  }
}

