export const REFERRAL_REWARD = 50_000;
export const DAILY_SPIN_LIMIT = 2;
export const SPIN_PRIZES = Object.freeze(Array.from({ length: 10 }, (_, index) => (index + 1) * 1000));

const rewardCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function rewardDay(time = new Date()) {
  const parts = Object.fromEntries(rewardCalendar.formatToParts(time).map(({ type, value }) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}

export function spinPrize() {
  const byte = new Uint8Array(1);
  do {
    crypto.getRandomValues(byte);
  } while (byte[0] >= 250);
  return SPIN_PRIZES[byte[0] % SPIN_PRIZES.length];
}

export function settlement(stake) {
  if (!Number.isSafeInteger(stake) || stake < 1 || stake > 1_000_000_000) {
    throw new RangeError('Invalid stake');
  }
  const fee = Math.floor(stake * 5 / 100);
  return { fee, payout: stake * 2 - fee };
}
