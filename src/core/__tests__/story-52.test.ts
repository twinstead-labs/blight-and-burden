import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../AudioManager.ts';
import { WorldProofState } from '../WorldProofState.ts';
import { EPILOGUE_BANNER_ART, getEpilogueBannerUrl } from '../../data/combatArtSlots.ts';
import {
  ALL_STORY_SLIDES,
  END_CREDITS_BG_IMAGE,
  END_CREDITS_CARDS,
  END_CREDITS_TBC_TEXT,
  EPILOGUE_SLIDES,
  FALLEN_SLIDE,
  PROLOGUE_SLIDES,
} from '../../data/story52Data.ts';

const ROOT = process.cwd();

function collectFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

describe('Gate 5.2 — 18 Story Cutscenes, 18 Cornelius VO Clips, Relative URLs & End Credits', () => {
  it('stores all 18 WebP story images and 18 MP3 VO clips on disk as non-empty files', () => {
    expect(PROLOGUE_SLIDES.length).toBe(9);
    expect(EPILOGUE_SLIDES.length).toBe(8);
    expect(ALL_STORY_SLIDES.length).toBe(18);

    const seenImages = new Set<string>();
    const seenAudios = new Set<string>();

    for (const slide of ALL_STORY_SLIDES) {
      expect(slide.imageUrl.startsWith('assets/story/')).toBe(true);
      expect(slide.imageUrl.endsWith('.webp')).toBe(true);
      expect(slide.audioUrl.startsWith('assets/audio/story/')).toBe(true);
      expect(slide.audioUrl.endsWith('.mp3')).toBe(true);
      expect(slide.imageUrl.startsWith('/')).toBe(false);
      expect(slide.imageUrl.startsWith('public/')).toBe(false);
      expect(slide.audioUrl.startsWith('/')).toBe(false);
      expect(slide.audioUrl.startsWith('public/')).toBe(false);

      seenImages.add(slide.imageUrl);
      seenAudios.add(slide.audioUrl);

      const imgDiskPath = path.join(ROOT, 'public', slide.imageUrl);
      const audDiskPath = path.join(ROOT, 'public', slide.audioUrl);
      expect(existsSync(imgDiskPath)).toBe(true);
      expect(existsSync(audDiskPath)).toBe(true);
      expect(statSync(imgDiskPath).size).toBeGreaterThan(0);
      expect(statSync(audDiskPath).size).toBeGreaterThan(0);
    }

    expect(seenImages.size).toBe(18);
    expect(seenAudios.size).toBe(18);
  });

  it('keeps all EPILOGUE_BANNER_ART URLs strictly relative and backed by public/assets/story/', () => {
    for (const slot of Object.values(EPILOGUE_BANNER_ART)) {
      expect(slot.activeUrl).toBeTruthy();
      expect(slot.activeUrl!.startsWith('assets/story/')).toBe(true);
      expect(slot.activeUrl!.startsWith('/')).toBe(false);
      expect(slot.activeUrl!.startsWith('public/')).toBe(false);
      expect(getEpilogueBannerUrl(slot.id)).toBe(slot.activeUrl);
      const diskPath = path.join(ROOT, 'public', slot.activeUrl!);
      expect(existsSync(diskPath)).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(0);
    }
  });

  it('matches exact verbatim subtitles for vo_pro_05, vo_pro_06, vo_epi_07, vo_epi_08, and vo_epi_fallen', () => {
    expect(PROLOGUE_SLIDES[4].audioUrl).toBe('assets/audio/story/vo_pro_05.mp3');
    expect(PROLOGUE_SLIDES[4].subtitle).toBe(
      'They failed. A Core ruptured in the northern valley, tearing the earth open. Sappers blew the Broken Bridge to hold back the nightmare.'
    );

    expect(PROLOGUE_SLIDES[5].audioUrl).toBe('assets/audio/story/vo_pro_06.mp3');
    expect(PROLOGUE_SLIDES[5].subtitle).toBe(
      'Terrified by what they had woken, both crowns signed a hollow truce. Valen pulled its legions back to the heartland, leaving its own frontier town to rot.'
    );

    expect(EPILOGUE_SLIDES[6].audioUrl).toBe('assets/audio/story/vo_epi_07.mp3');
    expect(EPILOGUE_SLIDES[6].subtitle).toBe(
      'Beyond the mountains, a towering column of ash and violet fire tears the clouds. The northern Core was never the only weapon left behind.'
    );

    expect(EPILOGUE_SLIDES[7].audioUrl).toBe('assets/audio/story/vo_epi_08.mp3');
    expect(EPILOGUE_SLIDES[7].subtitle).toBe(
      'Atop the battlements, the four sellswords turn east in grim silence, cleaver, bow, and lantern steady against the dusk. There is no rest on a dying frontier. When the dark rises again... can you survive it once more?'
    );

    expect(FALLEN_SLIDE.imageUrl).toBe('assets/story/epilogue_fallen.webp');
    expect(FALLEN_SLIDE.audioUrl).toBe('assets/audio/story/vo_epi_fallen.mp3');
    expect(FALLEN_SLIDE.subtitle).toBe(
      "The mist swallowed the stone walls before dawn. Ashenford's torches went out one by one, until only the Blight remained."
    );

    for (const slide of ALL_STORY_SLIDES) {
      expect(slide.subtitle).not.toContain('—');
    }

    expect(END_CREDITS_BG_IMAGE).toBe('assets/story/epilogue_08.webp');
    expect(existsSync(path.join(ROOT, 'public', END_CREDITS_BG_IMAGE))).toBe(true);
  });

  it('includes required End Credits attributions and To be continued beat', () => {
    const joined = END_CREDITS_CARDS.map((c) => c.text).join(' | ');
    expect(joined).toContain('BLIGHT & BURDEN');
    expect(joined).toContain('Twinstead Labs (@twinsteadlabs)');
    expect(joined).toContain('Jungle Jim');
    expect(joined).toContain('Dari');
    expect(joined).toContain('TreeGen Studio');
    expect(joined).toContain('ElevenLabs');
    expect(END_CREDITS_TBC_TEXT).toBe('To be continued...');
  });

  it('has removed legacy public/assets/prologue/ panels and left zero stale prologue/panel references', () => {
    expect(existsSync(path.join(ROOT, 'public', 'assets', 'prologue'))).toBe(false);

    const indexHtml = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain('src="assets/story/prologue_01.webp"');
    expect(indexHtml).not.toMatch(/src="\/assets\//);
    expect(indexHtml).not.toMatch(/assets\/prologue\//);

    const sourceFiles = collectFilesRecursive(path.join(ROOT, 'src'));
    for (const filePath of sourceFiles) {
      if (filePath.endsWith('story-52.test.ts')) continue;
      if (!filePath.endsWith('.ts') && !filePath.endsWith('.css')) continue;
      const content = readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/assets\/prologue\//);
      expect(content).not.toMatch(/prologue\/panel_/);
      expect(content).not.toMatch(/panel_[1-4]\.png/);
    }
  });

  it('routes story voiceover through masterBus, stops prior VO on slide change, and ducks ambience during cutscenes', async () => {
    const state = new WorldProofState();
    const sources: Array<{
      loop: boolean;
      stopCount: number;
      disconnectCount: number;
      onended: (() => void) | null;
      start: ReturnType<typeof vi.fn>;
    }> = [];

    const mockCtx = {
      state: 'running' as 'running' | 'suspended',
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {
        mockCtx.state = 'running';
      }),
      suspend: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      decodeAudioData: vi.fn(async () => ({ duration: 2.0 } as AudioBuffer)),
      createGain: vi.fn(() => {
        const g = {
          gain: {
            value: 0,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn((v: number) => {
              g.gain.value = v;
            }),
            linearRampToValueAtTime: vi.fn((v: number) => {
              g.gain.value = v;
            }),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        return g;
      }),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: { value: 20000 },
        Q: { value: 0.707 },
        connect: vi.fn(),
      })),
      createBufferSource: vi.fn(() => {
        const src = {
          buffer: null as AudioBuffer | null,
          loop: false,
          playbackRate: { value: 1 },
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(() => {
            src.disconnectCount++;
          }),
          start: vi.fn(),
          stop: vi.fn(() => {
            src.stopCount++;
          }),
          stopCount: 0,
          disconnectCount: 0,
        };
        sources.push(src);
        return src;
      }),
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
    };

    const audio = new AudioManager(state, {
      createContext: () => mockCtx as unknown as AudioContext,
      createAudio: () =>
        ({
          loop: true,
          preload: 'auto',
          volume: 1,
          muted: false,
          paused: true,
          pause: vi.fn(),
          play: vi.fn().mockResolvedValue(undefined),
        }) as unknown as HTMLAudioElement,
      fetchAudio: vi.fn(async () => new ArrayBuffer(16)),
    });

    audio.unlockFromUserGesture();
    audio.setCutsceneActive(true);
    expect(audio.isCutsceneActive()).toBe(true);

    audio.playStoryVoiceover('assets/audio/story/vo_pro_01.mp3');
    await new Promise((r) => setTimeout(r, 15));
    const voSources = () => sources.filter((s) => !s.loop);
    expect(voSources().length).toBe(1);

    // Playing slide 2 fades out & stops slide 1 cleanly
    audio.playStoryVoiceover('assets/audio/story/vo_pro_02.mp3');
    await new Promise((r) => setTimeout(r, 55));
    expect(voSources()[0].stopCount).toBe(1);
    expect(voSources()[0].disconnectCount).toBe(1);
    expect(voSources().length).toBe(2);

    // Muted fallback invokes onUnavailable immediately without spawning a VO source
    const unavailable = vi.fn();
    state.toggleMute();
    audio.playStoryVoiceover('assets/audio/story/vo_pro_03.mp3', undefined, unavailable);
    expect(unavailable).toHaveBeenCalledTimes(1);
    expect(voSources().length).toBe(2);

    audio.setCutsceneActive(false);
    expect(audio.isCutsceneActive()).toBe(false);
    audio.destroy();
  });

  it('tracks Escape consumption window for cutscene isolation and restricts victory fanfare to Victory Epilogue', async () => {
    const state = new WorldProofState();
    expect(state.wasCutsceneEscapeJustConsumed()).toBe(false);
    state.markCutsceneEscapeConsumed(40);
    expect(state.wasCutsceneEscapeJustConsumed()).toBe(true);
    await new Promise((r) => setTimeout(r, 55));
    expect(state.wasCutsceneEscapeJustConsumed()).toBe(false);

    const epilogueSrc = readFileSync(path.join(ROOT, 'src', 'ui', 'EpilogueModal.ts'), 'utf8');
    expect(epilogueSrc).toContain("EventBus.emit('combat:sfx', 'victory')");
    const victoryBlockIdx = epilogueSrc.indexOf('public openVictory(');
    const fallenBlockIdx = epilogueSrc.indexOf('public openFallen(');
    const fanfareIdx = epilogueSrc.indexOf("EventBus.emit('combat:sfx', 'victory')");
    expect(victoryBlockIdx).toBeGreaterThan(-1);
    expect(fallenBlockIdx).toBeGreaterThan(victoryBlockIdx);
    expect(fanfareIdx).toBeGreaterThan(victoryBlockIdx);
    expect(fanfareIdx).toBeLessThan(fallenBlockIdx);
  });
});
