/**
 * Plays the score in scenes.ts with the Web Audio API: electric piano, bass,
 * drums, pads and a few lead voices, plus the interface sounds. Changing scene
 * never cuts the music: the new arrangement enters on the next bar.
 *
 * Kind to the machine: notes are scheduled in small batches a few times a
 * second, every voice frees itself when it ends, and the audio engine is
 * suspended while the tab is hidden or the music is off.
 */
import { SCENES, type LeadVoice, type Scene, type SceneId } from "./scenes";

const BPM = 86;
const SWING = 0.12;
/** How far ahead notes are scheduled (s) and how often (ms). Survives a busy main thread. */
const AHEAD = 0.4;
const TICK_MS = 120;
const LEVEL = 0.8;

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);

export class Soundscape {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private room!: GainNode;
  private sfx!: GainNode;
  private lofi!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private timer: number | null = null;
  private idle: number | null = null;
  private step = 0;
  private bar = 0;
  private nextTime = 0;
  private scene: SceneId = "home";
  private pending: SceneId | null = null;
  private playing = false;

  get isPlaying() {
    return this.playing;
  }

  private build(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = LEVEL;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.2;
    this.master.connect(limiter).connect(ctx.destination);

    this.lofi = ctx.createBiquadFilter();
    this.lofi.type = "lowpass";
    this.lofi.frequency.value = SCENES[this.scene].tone;
    this.lofi.Q.value = 0.3;
    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.lofi).connect(this.master);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.7;
    this.sfx.connect(this.master);

    // A small room: two filtered echoes (far cheaper than a convolution reverb).
    this.room = ctx.createGain();
    this.room.gain.value = 0.5;
    for (const [time, fb] of [[(60 / BPM) * 0.75, 0.34], [0.093, 0.28]] as const) {
      const d = ctx.createDelay(1);
      d.delayTime.value = time;
      const g = ctx.createGain();
      g.gain.value = fb;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2200;
      this.room.connect(d);
      d.connect(lp).connect(g).connect(d);
      lp.connect(this.music);
    }

    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    let seed = 26;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
  }

  private live(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.build(new Ctor({ latencyHint: "playback" }));
      document.addEventListener("visibilitychange", this.onVisibility);
    }
    return this.ctx as AudioContext;
  }

  /** A hidden tab makes no sound and does no work. */
  private onVisibility = () => {
    const ctx = this.ctx as AudioContext | null;
    if (!ctx) return;
    if (document.visibilityState === "hidden") void ctx.suspend();
    else if (this.playing) void ctx.resume();
  };

  /** Starts the music. Resolves to false when the browser does not allow sound yet. */
  async start(): Promise<boolean> {
    const ctx = this.live();
    if (!ctx) return false;
    if (this.idle) window.clearTimeout(this.idle);
    this.idle = null;
    // resume() can stay pending forever without a user gesture: do not wait on it.
    if (ctx.state !== "running") await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => window.setTimeout(r, 400))]);
    if (ctx.state !== "running") return false;
    if (this.playing) return true;
    this.playing = true;
    this.step = 0;
    this.bar = 0;
    this.nextTime = ctx.currentTime + 0.08;
    this.music.gain.cancelScheduledValues(ctx.currentTime);
    this.music.gain.setTargetAtTime(1, ctx.currentTime, 0.7);
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
    return true;
  }

  stop(): void {
    const ctx = this.ctx as AudioContext | null;
    if (!ctx || !this.playing) return;
    this.playing = false;
    this.music.gain.cancelScheduledValues(ctx.currentTime);
    this.music.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
    // Once the fade is over the audio thread has nothing to do: let it sleep.
    this.idle = window.setTimeout(() => void ctx.suspend(), 1500);
  }

  /** The arrangement to play. Takes over on the next bar. */
  setScene(id: SceneId): void {
    if (this.playing) this.pending = id;
    else this.scene = id;
  }

  /** Renders `bars` of a scene into an offline context (used to check levels). */
  renderOffline(ctx: OfflineAudioContext, id: SceneId, bars: number): void {
    this.scene = id;
    this.build(ctx);
    this.music.gain.value = 1;
    const dur = 60 / BPM / 4;
    for (let i = 0; i < bars * 16; i++) {
      this.bar = Math.floor(i / 16);
      this.playStep(SCENES[id], i % 16, 0.05 + i * dur + (i % 2 ? dur * SWING : 0));
    }
  }

  private schedule(): void {
    const ctx = this.ctx!;
    if (ctx.state !== "running") return;
    const dur = 60 / BPM / 4;
    // After a long stall, skip ahead instead of playing a pile of late notes.
    if (this.nextTime < ctx.currentTime - 0.05) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + AHEAD) {
      if (this.step === 0 && this.pending) {
        this.scene = this.pending;
        this.pending = null;
        this.bar = 0;
        this.lofi.frequency.setTargetAtTime(SCENES[this.scene].tone, this.nextTime, 0.4);
      }
      this.playStep(SCENES[this.scene], this.step, this.nextTime + (this.step % 2 ? dur * SWING : 0));
      this.nextTime += dur;
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
    }
  }

  private playStep(sc: Scene, s: number, t: number): void {
    const chord = sc.chords[this.bar % sc.chords.length]!;
    const root = chord[0]!;
    const upper = chord.slice(1);
    const beat = 60 / BPM;
    if (s === 0 && sc.pad) this.pad(upper, t, beat * 4.2, 0.03 * sc.pad);
    if (sc.keys?.[s]) this.keys(upper, t, beat * (sc.keys[s]! > 0.9 ? 3 : 0.9), 0.075 * sc.keys[s]!);
    if (sc.bass?.[s]) this.bass(root + (s === 13 ? 7 : 0), t, beat * 0.85, 0.26 * sc.bass[s]!);
    if (sc.kick?.[s]) this.kick(t, sc.kick[s]!);
    if (sc.snare?.[s]) this.snare(t, sc.snare[s]!);
    if (sc.hat?.[s]) this.noise(t, 0.045, "highpass", 7600, 0.07 * sc.hat[s]!);
    if (sc.rim?.[s]) this.tone(1750, t, 0.03, 0.05 * sc.rim[s]!, "triangle", this.music);
    const a = sc.arp?.[s];
    if (a !== undefined && a >= 0) this.voice(sc.arpVoice ?? "bell", chord[a % chord.length]! + (a % chord.length === 0 ? 24 : 12), t, 0.035);
    const n = sc.lead?.[(this.bar % 2) * 16 + s];
    if (n != null) this.voice(sc.leadVoice ?? "bell", 60 + n, t, 0.05);
  }

  // ---------------------------------------------------------------- voices
  private tone(freq: number, t: number, dur: number, gain: number, type: OscillatorType, out: AudioNode, attack = 0.006): OscillatorNode {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.02, dur));
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + Math.max(attack + 0.02, dur) + 0.02);
    return o;
  }

  private voice(kind: LeadVoice, note: number, t: number, gain: number): void {
    const f = mtof(note);
    const send = (o: OscillatorNode, g: number) => {
      const s = this.ctx!.createGain();
      s.gain.setValueAtTime(g, t);
      s.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      o.connect(s).connect(this.room);
    };
    if (kind === "bell") {
      send(this.tone(f, t, 1.1, gain, "sine", this.music), gain * 0.7);
      this.tone(f * 3.01, t, 0.35, gain * 0.22, "sine", this.music);
    } else if (kind === "pluck") {
      send(this.tone(f, t, 0.24, gain * 1.1, "triangle", this.music), gain * 0.6);
    } else if (kind === "flute") {
      send(this.tone(f, t, 0.7, gain, "sine", this.music, 0.05), gain * 0.6);
      this.tone(f * 2, t, 0.5, gain * 0.12, "sine", this.music, 0.07);
    } else {
      send(this.tone(f, t, 0.8, gain, "sine", this.music), gain * 0.5);
      this.tone(f * 2.001, t, 0.4, gain * 0.25, "triangle", this.music);
    }
  }

  private keys(notes: number[], t: number, dur: number, gain: number): void {
    notes.forEach((n, i) => {
      const at = t + i * 0.011; // gentle strum
      this.tone(mtof(n), at, dur, gain * 0.8, "sine", this.music, 0.01);
      this.tone(mtof(n) * 2.001, at, dur * 0.45, gain * 0.16, "triangle", this.music, 0.008);
    });
  }

  private pad(notes: number[], t: number, dur: number, gain: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.9);
    g.gain.setValueAtTime(gain, t + dur - 1);
    g.gain.linearRampToValueAtTime(0, t + dur);
    lp.connect(g).connect(this.music);
    notes.forEach((n, i) => {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = mtof(n);
      o.detune.value = i % 2 ? 6 : -6;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.02);
    });
  }

  private bass(note: number, t: number, dur: number, gain: number): void {
    this.tone(mtof(note), t, dur, gain, "sine", this.music, 0.008);
    this.tone(mtof(note) * 2, t, dur * 0.5, gain * 0.22, "triangle", this.music, 0.006);
  }

  private kick(t: number, v: number): void {
    const o = this.tone(130, t, 0.3, 0.32 * v, "sine", this.music, 0.002);
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
  }

  private snare(t: number, v: number): void {
    this.noise(t, 0.16, "bandpass", 1900, 0.24 * v);
    this.tone(205, t, 0.09, 0.1 * v, "triangle", this.music, 0.002);
  }

  private noise(t: number, dur: number, type: BiquadFilterType, freq: number, gain: number, out: AudioNode = this.music): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, (t * 7.3) % 0.7);
    src.stop(t + dur + 0.02);
  }

  // ---------------------------------------------------------------- interface sounds
  /** Notes in the key of the score, so an effect never clashes with the music. */
  private chime(notes: number[], gap: number, dur: number, gain: number, type: OscillatorType = "triangle"): void {
    if (!this.playing || this.ctx?.state !== "running") return;
    const t = this.ctx.currentTime + 0.01;
    notes.forEach((n, i) => this.tone(mtof(n), t + i * gap, dur, gain, type, this.sfx));
  }

  tap(): void {
    this.chime([84], 0, 0.07, 0.08);
  }

  /** Between chapters: a soft breath of air and two notes. */
  transition(): void {
    if (!this.playing || this.ctx?.state !== "running") return;
    this.noise(this.ctx.currentTime, 0.3, "bandpass", 1100, 0.05, this.sfx);
    this.chime([76, 83], 0.06, 0.2, 0.04, "sine");
  }

  /** A right guess. */
  correct(): void {
    this.chime([72, 76, 79, 84], 0.07, 0.45, 0.09);
  }

  /** A wrong guess: friendly, never a buzzer. */
  wrong(): void {
    this.chime([67, 64], 0.13, 0.3, 0.07, "sine");
  }

  /**
   * A snare roll that swells, for the scene before the persona. The music steps
   * back while it lasts. Returns the function that ends it, early or on time.
   */
  drumroll(delay: number, dur: number): () => void {
    const ctx = this.ctx;
    if (!this.playing || ctx?.state !== "running") return () => {};
    const t = ctx.currentTime + delay;
    const out = this.roll(t, dur);
    this.music.gain.setTargetAtTime(0.4, t, 0.25);
    return () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.015);
      if (!this.playing) return;
      this.music.gain.cancelScheduledValues(now);
      this.music.gain.setTargetAtTime(1, now, 0.5);
    };
  }

  /** One noise source whose level is struck about 21 times a second: a handful of nodes for the whole roll. */
  private roll(t: number, dur: number): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const skin = ctx.createOscillator();
    skin.type = "triangle";
    skin.frequency.value = 190;
    const wires = ctx.createBiquadFilter();
    wires.type = "bandpass";
    wires.frequency.value = 1900;
    wires.Q.value = 0.6;
    const sticks = ctx.createGain();
    sticks.gain.value = 0;
    const body = ctx.createGain();
    body.gain.value = 0.35;
    const out = ctx.createGain();
    src.connect(wires).connect(sticks);
    skin.connect(body).connect(sticks);
    sticks.connect(out).connect(this.sfx);
    const gap = 0.047;
    for (let i = 0; i * gap < dur; i++) {
      const at = t + i * gap;
      const swell = 0.12 + 0.88 * (i * gap / dur) ** 2;
      // The two hands are never quite equal.
      sticks.gain.setValueAtTime(0.62 * swell * (i % 2 ? 0.8 : 1), at);
      sticks.gain.exponentialRampToValueAtTime(0.12 * swell, at + gap * 0.9);
    }
    sticks.gain.setTargetAtTime(0, t + dur, 0.03);
    for (const n of [src, skin]) {
      n.start(t);
      n.stop(t + dur + 0.3);
    }
    return out;
  }

  /** The persona appears: a cymbal, a low drum and a bright chord. */
  reveal(): void {
    if (!this.playing || this.ctx?.state !== "running") return;
    this.crash(this.ctx.currentTime + 0.01);
    this.chime([72, 76, 79, 83, 88], 0.07, 0.55, 0.07);
  }

  private crash(t: number): void {
    this.noise(t, 1.3, "highpass", 5200, 0.16, this.sfx);
    const drum = this.tone(120, t, 0.35, 0.3, "sine", this.sfx, 0.002);
    drum.frequency.setValueAtTime(120, t);
    drum.frequency.exponentialRampToValueAtTime(48, t + 0.14);
  }

  finale(): void {
    this.chime([60, 64, 67, 72, 76, 79, 84], 0.06, 0.9, 0.07);
  }
}

let singleton: Soundscape | null = null;
export function getSoundscape(): Soundscape {
  singleton ??= new Soundscape();
  return singleton;
}
