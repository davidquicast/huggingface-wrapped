import type { StoryChapterKind } from "@/domain/types";

/**
 * The score. One piece of music (same tempo, same key centre) with a different
 * arrangement for every chapter, so the soundtrack follows the story. All of
 * it is original and synthesised live: no audio files, no samples, no licences.
 */

export type SceneId = StoryChapterKind | "loading" | "home";
export type LeadVoice = "bell" | "pluck" | "flute" | "keys";

export interface Scene {
  /** Four bars of chords, as MIDI notes; the first note is the root. */
  chords: number[][];
  /** 16 steps per bar, 0 to 1 = how hard. */
  kick?: number[];
  snare?: number[];
  hat?: number[];
  rim?: number[];
  bass?: number[];
  /** Chord stabs. */
  keys?: number[];
  /** Broken chord, as indexes into the chord (negative = rest). */
  arp?: number[];
  arpVoice?: LeadVoice;
  /** Two-bar melody: scale degrees over the root of the bar (null = rest). */
  lead?: Array<number | null>;
  leadVoice?: LeadVoice;
  /** Long soft chord under everything, 0 to 1. */
  pad?: number;
  /** Low-pass of the whole mix in Hz: lower = warmer, further away. */
  tone: number;
}

const _ = null;
const FM9 = [41, 57, 60, 64, 67];
const EM7 = [40, 55, 59, 62, 67];
const DM9 = [38, 53, 57, 60, 64];
const CM9 = [36, 55, 59, 62, 64];
const AM9 = [45, 55, 59, 60, 64];
const G13 = [43, 53, 57, 59, 64];
const GSUS = [43, 55, 57, 60, 62];
const BBM7 = [46, 57, 60, 62, 65];
const E7 = [40, 56, 59, 62, 67];

const BOOM_BAP = {
  kick: [1, 0, 0, 0, 0, 0, 0, 0.6, 0.9, 0, 0, 0, 0, 0, 0, 0],
  snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0.2],
  hat: [0.7, 0.2, 0.5, 0.2, 0.7, 0.2, 0.5, 0.35, 0.7, 0.2, 0.5, 0.2, 0.7, 0.2, 0.5, 0.45],
};
const FOUR = {
  kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  snare: [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0],
  hat: [0.1, 0.15, 0.9, 0.2, 0.1, 0.15, 0.9, 0.2, 0.1, 0.15, 0.9, 0.2, 0.1, 0.3, 0.9, 0.4],
};
const HALF = {
  kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0],
  rim: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
};
const BOSSA = {
  kick: [0.9, 0, 0, 0.5, 0.8, 0, 0, 0.5, 0.9, 0, 0, 0.5, 0.8, 0, 0, 0],
  rim: [1, 0, 0, 0.8, 0, 0, 0.9, 0, 0, 0, 0.9, 0, 0.8, 0, 0, 0],
  hat: [0.4, 0.2, 0.35, 0.2, 0.4, 0.2, 0.35, 0.2, 0.4, 0.2, 0.35, 0.2, 0.4, 0.2, 0.35, 0.2],
};
const BASS_WALK = [1, 0, 0, 0.6, 0, 0, 1, 0, 0, 0, 0.7, 0, 0, 0.5, 0, 0];
const BASS_PUMP = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5];
const BASS_LONG = [1, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0];
const KEYS_SOFT = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0];
const KEYS_STAB = [0.8, 0, 0, 0.7, 0, 0, 0.8, 0, 0, 0, 0.6, 0, 0, 0.5, 0, 0];

export const SCENES: Record<SceneId, Scene> = {
  home: { chords: [FM9, EM7, DM9, CM9], ...BOOM_BAP, bass: BASS_WALK, keys: KEYS_SOFT, tone: 4200, pad: 0.4 },
  loading: { chords: [DM9, DM9, GSUS, GSUS], kick: [1, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0, 0, 0, 0, 0], hat: [0, 0, 0.4, 0, 0, 0, 0.4, 0, 0, 0, 0.4, 0, 0, 0, 0.4, 0], arp: [0, -1, 1, -1, 2, -1, 3, -1, 4, -1, 3, -1, 2, -1, 1, -1], arpVoice: "pluck", pad: 0.7, tone: 2600 },
  intro: { chords: [FM9, EM7, DM9, CM9], ...HALF, bass: BASS_LONG, keys: KEYS_SOFT, arp: [1, -1, 2, -1, 3, -1, 4, -1, 3, -1, 2, -1, 4, -1, 3, -1], arpVoice: "bell", pad: 0.8, tone: 5200 },
  creations: { chords: [AM9, FM9, CM9, G13], ...BOOM_BAP, bass: BASS_WALK, keys: KEYS_SOFT, arp: [0, 1, 2, -1, 3, -1, 2, 1, 0, 1, 2, -1, 4, -1, 3, -1], arpVoice: "pluck", tone: 5600, pad: 0.3 },
  spotlight: { chords: [DM9, DM9, E7, AM9], kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], hat: [0.8, 0, 0.3, 0, 0.8, 0, 0.3, 0, 0.8, 0, 0.3, 0, 0.8, 0, 0.3, 0.3], bass: [1, 0, 0, 0, 0, 0, 0.7, 0, 1, 0, 0, 0, 0, 0, 0.7, 0], pad: 0.8, lead: [_, _, _, _, 14, _, _, _, _, _, 12, _, _, _, _, _, _, _, _, _, 15, _, _, _, _, _, _, _, _, _, _, _], leadVoice: "bell", tone: 3400 },
  stack: { chords: [DM9, G13, CM9, AM9], ...BOOM_BAP, rim: [0, 0, 0, 0.6, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0], bass: BASS_WALK, keys: KEYS_STAB, tone: 5000 },
  rhythm: { chords: [AM9, FM9, CM9, GSUS], ...FOUR, bass: BASS_PUMP, keys: [0, 0, 0, 0.8, 0, 0, 0.8, 0, 0, 0, 0, 0.8, 0, 0, 0.8, 0], arp: [0, -1, 2, 1, -1, 3, -1, 2, 0, -1, 2, 1, -1, 4, -1, 3], arpVoice: "pluck", tone: 6800 },
  crew: { chords: [CM9, AM9, FM9, GSUS], ...FOUR, bass: BASS_WALK, keys: KEYS_STAB, lead: [12, _, _, 14, _, _, 16, _, _, _, _, _, 19, _, _, _, 16, _, _, 14, _, _, 12, _, _, _, _, _, _, _, _, _], leadVoice: "keys", tone: 5600 },
  community: { chords: [FM9, G13, EM7, AM9], ...BOOM_BAP, bass: BASS_WALK, keys: KEYS_SOFT, lead: [16, _, _, _, 14, _, 12, _, _, _, _, _, _, _, _, _, 12, _, _, _, 14, _, 16, _, _, _, 19, _, _, _, _, _], leadVoice: "flute", pad: 0.6, tone: 5000 },
  voice: { chords: [DM9, G13, CM9, FM9], ...BOSSA, bass: [1, 0, 0, 0.6, 0.8, 0, 0, 0, 1, 0, 0, 0.6, 0.8, 0, 0, 0], keys: KEYS_STAB, lead: [_, _, 14, _, _, 12, _, _, 10, _, _, _, _, _, _, _, _, _, 12, _, _, 14, _, _, 17, _, _, _, _, _, _, _], leadVoice: "flute", tone: 5200 },
  papers: { chords: [CM9, EM7, FM9, GSUS], ...HALF, keys: KEYS_SOFT, arp: [1, -1, -1, 2, -1, -1, 3, -1, -1, 4, -1, -1, 3, -1, 2, -1], arpVoice: "keys", pad: 0.7, tone: 4200 },
  discovery: { chords: [BBM7, AM9, DM9, CM9], ...HALF, hat: [0.4, 0, 0.3, 0, 0.4, 0, 0.3, 0.2, 0.4, 0, 0.3, 0, 0.4, 0.2, 0.3, 0], bass: BASS_LONG, arp: [4, -1, 3, 2, -1, 1, -1, 3, 4, -1, 2, -1, 3, -1, 1, -1], arpVoice: "bell", tone: 5000, pad: 0.4 },
  twin: { chords: [FM9, EM7, AM9, DM9], ...HALF, bass: BASS_LONG, keys: KEYS_SOFT, lead: [_, _, _, _, 16, _, _, _, 19, _, _, _, 16, _, _, _, _, _, _, _, 14, _, _, _, 12, _, _, _, _, _, _, _], leadVoice: "bell", pad: 0.9, tone: 3800 },
  persona: { chords: [FM9, G13, AM9, CM9], ...BOOM_BAP, bass: BASS_WALK, keys: KEYS_STAB, lead: [12, _, 14, _, 16, _, _, _, 19, _, _, _, 21, _, 19, _, 16, _, _, _, 14, _, _, _, 16, _, _, _, _, _, _, _], leadVoice: "keys", pad: 0.6, tone: 6400 },
  ahead: { chords: [FM9, CM9, DM9, GSUS], arp: [1, -1, 2, -1, 3, -1, 4, -1, 3, -1, 4, -1, 2, -1, 3, -1], arpVoice: "bell", bass: BASS_LONG, pad: 1, tone: 4400 },
  finale: { chords: [FM9, G13, EM7, AM9], ...FOUR, bass: BASS_WALK, keys: KEYS_STAB, lead: [16, _, _, 19, _, _, 21, _, _, _, 19, _, 16, _, _, _, 14, _, _, 16, _, _, 19, _, _, _, _, _, _, _, _, _], leadVoice: "bell", pad: 0.5, tone: 7200 },
};
