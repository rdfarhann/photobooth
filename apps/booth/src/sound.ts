const KEY = 'booth.sound';
let context: AudioContext | null = null;

export const soundOn = () => localStorage.getItem(KEY) !== 'off';
export const setSound = (on: boolean) => {
  localStorage.setItem(KEY, on ? 'on' : 'off');
};

/** Browser baru mengizinkan suara setelah tamu menekan sesuatu. */
export function wakeSound() {
  if (!soundOn()) return;
  context ??= new AudioContext();
  void context.resume();
}

function tone(frequency: number, seconds: number, volume: number) {
  if (!context || !soundOn()) return;
  const start = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
}

export const playTick = () => {
  tone(740, 0.12, 0.25);
};
export const playShutter = () => {
  tone(1480, 0.28, 0.3);
};
