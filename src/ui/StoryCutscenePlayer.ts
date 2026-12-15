import type { AudioManager } from '../core/AudioManager.ts';
import type { EpilogueReport } from '../core/EpilogueSystem.ts';
import type { WorldProofState } from '../core/WorldProofState.ts';
import {
  END_CREDITS_BG_IMAGE,
  END_CREDITS_CARDS,
  END_CREDITS_TBC_TEXT,
  EPILOGUE_SLIDES,
  PROLOGUE_SLIDES,
  type StorySlide,
} from '../data/story52Data.ts';

type CutsceneMode = 'none' | 'prologue' | 'epilogue-slides' | 'epilogue-credits';

export class StoryCutscenePlayer {
  private readonly root: HTMLElement;
  private readonly state: WorldProofState;
  private readonly audio: AudioManager;

  private readonly overlayEl: HTMLElement;
  private readonly slideStageEl: HTMLElement;
  private readonly imgEl: HTMLImageElement;
  private readonly phaseLabelEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly adaptiveBadgeEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly pipsEl: HTMLElement;
  private readonly skipInlineEl: HTMLButtonElement;
  private readonly creditsStageEl: HTMLElement;
  private readonly creditsBgEl: HTMLImageElement;
  private readonly creditsCardsEl: HTMLElement;
  private readonly creditsTbcEl: HTMLElement;
  private readonly creditsSkipInlineEl: HTMLButtonElement;

  private mode: CutsceneMode = 'none';
  private slides: readonly StorySlide[] = [];
  private slideIndex = 0;
  private advanceTimer?: number;
  private watchdogTimer?: number;
  private creditsTimers: number[] = [];
  private epilogueReport: EpilogueReport | null = null;
  private onCompleteCb?: () => void;

  constructor(root: HTMLElement, state: WorldProofState, audio: AudioManager) {
    this.root = root;
    this.state = state;
    this.audio = audio;

    this.overlayEl = document.createElement('div');
    this.overlayEl.id = 'story-cutscene-overlay';
    this.overlayEl.className = 'story-cutscene-overlay hidden';
    this.overlayEl.setAttribute('role', 'dialog');
    this.overlayEl.setAttribute('aria-modal', 'true');
    this.overlayEl.setAttribute('aria-label', 'Story Cutscene');

    this.overlayEl.innerHTML = `
      <div class="story-stage" id="story-slide-stage">
        <div class="story-media-frame">
          <img class="story-art-img" id="story-art-img" src="assets/story/prologue_01.webp" alt="" decoding="async" />
          <div class="story-letterbox-vignette" aria-hidden="true"></div>
        </div>

        <div class="story-topbar">
          <div class="story-heading-group">
            <span class="story-phase-pill" id="story-phase-pill">PROLOGUE · 1/9</span>
            <h2 class="story-scene-title" id="story-scene-title">1452 · THE NORTHERN VALLEY</h2>
          </div>
          <div class="story-adaptive-badge hidden" id="story-adaptive-badge"></div>
        </div>

        <div class="story-bottom-bar">
          <div class="story-subtitle-box">
            <p class="story-subtitle-text" id="story-subtitle-text"></p>
          </div>
          <div class="story-controls-row">
            <div class="story-pips" id="story-pips"></div>
            <span class="story-hint-text">Click / [Space] Next</span>
            <span class="story-hint-sep">·</span>
            <button type="button" class="story-skip-inline" id="btn-story-skip">[Esc] Skip</button>
          </div>
        </div>
      </div>

      <div class="story-credits-stage hidden" id="story-credits-stage">
        <img
          class="story-credits-bg"
          id="story-credits-bg"
          src="${END_CREDITS_BG_IMAGE}"
          alt=""
          aria-hidden="true"
          decoding="async"
        />
        <div class="story-credits-track" id="story-credits-cards"></div>
        <div class="story-credits-tbc hidden" id="story-credits-tbc">${END_CREDITS_TBC_TEXT}</div>
        <div class="story-credits-footer">
          <span class="story-hint-text">Click / [Space]</span>
          <span class="story-hint-sep">·</span>
          <button type="button" class="story-skip-inline" id="btn-credits-skip">[Esc] Skip Credits</button>
        </div>
      </div>
    `;

    this.root.appendChild(this.overlayEl);

    this.slideStageEl = this.overlayEl.querySelector('#story-slide-stage')!;
    this.imgEl = this.overlayEl.querySelector('#story-art-img')!;
    this.phaseLabelEl = this.overlayEl.querySelector('#story-phase-pill')!;
    this.titleEl = this.overlayEl.querySelector('#story-scene-title')!;
    this.adaptiveBadgeEl = this.overlayEl.querySelector('#story-adaptive-badge')!;
    this.subtitleEl = this.overlayEl.querySelector('#story-subtitle-text')!;
    this.pipsEl = this.overlayEl.querySelector('#story-pips')!;
    this.skipInlineEl = this.overlayEl.querySelector('#btn-story-skip')!;
    this.creditsStageEl = this.overlayEl.querySelector('#story-credits-stage')!;
    this.creditsBgEl = this.overlayEl.querySelector('#story-credits-bg')!;
    this.creditsCardsEl = this.overlayEl.querySelector('#story-credits-cards')!;
    this.creditsTbcEl = this.overlayEl.querySelector('#story-credits-tbc')!;
    this.creditsSkipInlineEl = this.overlayEl.querySelector('#btn-credits-skip')!;

    this.bindEvents();
  }

  public isCutsceneActive(): boolean {
    return this.mode !== 'none';
  }

  private bindEvents(): void {
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu']) {
      this.overlayEl.addEventListener(ev, (e) => e.stopPropagation());
    }

    this.skipInlineEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.state.markCutsceneEscapeConsumed(220);
      this.skipCurrentPhase();
    });

    this.creditsSkipInlineEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.state.markCutsceneEscapeConsumed(220);
      this.finish();
    });

    this.slideStageEl.addEventListener('click', () => {
      if (this.mode === 'prologue' || this.mode === 'epilogue-slides') {
        this.advanceSlide();
      }
    });

    this.creditsStageEl.addEventListener('click', () => {
      if (this.mode === 'epilogue-credits') {
        this.finish();
      }
    });

    window.addEventListener('keydown', this.onKeyDown, { capture: true });
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.mode === 'none') return;
    if (e.code === 'Space' || e.code === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (this.mode === 'epilogue-credits') {
        this.finish();
      } else {
        this.advanceSlide();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      this.state.markCutsceneEscapeConsumed(220);
      this.skipCurrentPhase();
    }
  };

  private clearTimers(): void {
    if (this.advanceTimer !== undefined) {
      window.clearTimeout(this.advanceTimer);
      this.advanceTimer = undefined;
    }
    if (this.watchdogTimer !== undefined) {
      window.clearTimeout(this.watchdogTimer);
      this.watchdogTimer = undefined;
    }
    for (const id of this.creditsTimers) {
      window.clearTimeout(id);
    }
    this.creditsTimers = [];
  }

  public playPrologue(onComplete?: () => void): void {
    this.stopInternal(false);
    this.mode = 'prologue';
    this.slides = PROLOGUE_SLIDES;
    this.slideIndex = 0;
    this.epilogueReport = null;
    this.onCompleteCb = onComplete;

    this.enterOverlay();
    this.renderCurrentSlide();
  }

  public playEpilogueWithCredits(report: EpilogueReport, onComplete: (report: EpilogueReport) => void): void {
    this.stopInternal(false);
    this.mode = 'epilogue-slides';
    this.slides = EPILOGUE_SLIDES;
    this.slideIndex = 0;
    this.epilogueReport = report;
    this.onCompleteCb = () => onComplete(report);

    this.enterOverlay();
    this.renderCurrentSlide();
  }

  private enterOverlay(): void {
    this.audio.unlockFromUserGesture();
    this.audio.setCutsceneActive(true);
    this.state.setCutsceneActive(true);
    this.overlayEl.classList.remove('hidden', 'fade-out');
    this.slideStageEl.classList.remove('hidden');
    this.creditsStageEl.classList.add('hidden');
    this.skipInlineEl.textContent = '[Esc] Skip';
  }

  private renderCurrentSlide(): void {
    this.clearTimers();
    const slide = this.slides[this.slideIndex];
    if (!slide) {
      this.completeSlidePhase();
      return;
    }

    const total = this.slides.length;
    const phaseName = slide.phase === 'prologue' ? 'PROLOGUE' : 'EPILOGUE';
    this.phaseLabelEl.textContent = `${phaseName} · ${this.slideIndex + 1}/${total}`;
    this.titleEl.textContent = slide.title;
    this.subtitleEl.textContent = slide.subtitle;

    if (slide.phase === 'epilogue' && this.slideIndex === 0 && this.epilogueReport) {
      const containText = this.epilogueReport.ledger.leadLinedShielded
        ? 'Lead-Lined Vault'
        : 'Unshielded Quarantine';
      this.adaptiveBadgeEl.textContent = `${this.epilogueReport.eyebrow} · ${containText}`;
      this.adaptiveBadgeEl.classList.remove('hidden');
    } else {
      this.adaptiveBadgeEl.textContent = '';
      this.adaptiveBadgeEl.classList.add('hidden');
    }

    this.pipsEl.innerHTML = this.slides
      .map((_, i) => {
        const cls = i < this.slideIndex ? 'story-pip done' : i === this.slideIndex ? 'story-pip active' : 'story-pip';
        return `<span class="${cls}"></span>`;
      })
      .join('');

    this.imgEl.className = 'story-art-img is-transitioning';
    this.imgEl.src = slide.imageUrl;
    this.imgEl.alt = slide.title;
    void this.imgEl.offsetWidth;
    this.imgEl.className = `story-art-img kb-${slide.kenBurns}`;

    if (slide.sfxCue !== 'none') {
      this.audio.playStoryCue(slide.sfxCue);
    }

    const tokenSlide = this.slideIndex;
    const tokenMode = this.mode;
    this.audio.playStoryVoiceover(
      slide.audioUrl,
      () => {
        if (this.mode !== tokenMode || this.slideIndex !== tokenSlide) return;
        this.clearTimers();
        this.advanceTimer = window.setTimeout(() => {
          if (this.mode === tokenMode && this.slideIndex === tokenSlide) {
            this.advanceSlide();
          }
        }, 550);
      },
      () => {
        if (this.mode !== tokenMode || this.slideIndex !== tokenSlide) return;
        this.clearTimers();
        this.advanceTimer = window.setTimeout(() => {
          if (this.mode === tokenMode && this.slideIndex === tokenSlide) {
            this.advanceSlide();
          }
        }, slide.fallbackDurationMs);
      }
    );

    // Watchdog prevents indefinite hang if a browser drops onended
    this.watchdogTimer = window.setTimeout(() => {
      if (this.mode === tokenMode && this.slideIndex === tokenSlide) {
        this.advanceSlide();
      }
    }, Math.max(slide.fallbackDurationMs + 14000, 24000));
  }

  private advanceSlide(): void {
    this.clearTimers();
    this.audio.stopStoryVoiceover();
    if (this.slideIndex + 1 < this.slides.length) {
      this.slideIndex++;
      this.renderCurrentSlide();
    } else {
      this.completeSlidePhase();
    }
  }

  private completeSlidePhase(): void {
    if (this.mode === 'prologue') {
      this.finish();
    } else if (this.mode === 'epilogue-slides') {
      this.startCreditsPhase();
    }
  }

  private skipCurrentPhase(): void {
    this.clearTimers();
    this.audio.stopStoryVoiceover();
    if (this.mode === 'epilogue-slides') {
      this.startCreditsPhase();
      return;
    }
    this.finish();
  }

  private startCreditsPhase(): void {
    this.clearTimers();
    this.audio.stopStoryVoiceover();
    this.mode = 'epilogue-credits';
    this.slideStageEl.classList.add('hidden');
    this.creditsStageEl.classList.remove('hidden', 'fade-in');
    this.creditsTbcEl.classList.add('hidden');
    this.creditsCardsEl.classList.remove('hidden', 'scroll-active');
    this.creditsBgEl.classList.remove('zoom-active');
    void this.creditsBgEl.offsetWidth;
    this.creditsBgEl.classList.add('zoom-active');
    this.creditsSkipInlineEl.textContent = '[Esc] Skip Credits';

    this.creditsCardsEl.innerHTML = END_CREDITS_CARDS.map(
      (c) => `
        <div class="credits-card ${c.highlight ? 'highlight' : ''}">
          <div class="credits-role">${c.role}</div>
          <div class="credits-text">${c.text}</div>
        </div>
      `
    ).join('');

    // ~0.8s dark beat, ~10.2s rolling attribution, ~2.2s centered "To be continued..." beat (~13.2s total)
    this.creditsTimers.push(
      window.setTimeout(() => {
        if (this.mode !== 'epilogue-credits') return;
        this.creditsStageEl.classList.add('fade-in');
        this.creditsCardsEl.classList.add('scroll-active');
      }, 800),
      window.setTimeout(() => {
        if (this.mode !== 'epilogue-credits') return;
        this.creditsCardsEl.classList.add('hidden');
        this.creditsTbcEl.classList.remove('hidden');
      }, 11000),
      window.setTimeout(() => {
        if (this.mode !== 'epilogue-credits') return;
        this.finish();
      }, 13200)
    );
  }

  private finish(): void {
    const cb = this.onCompleteCb;
    this.stopInternal(true);
    cb?.();
  }

  private stopInternal(restoreAudioAndState: boolean): void {
    this.clearTimers();
    this.audio.stopStoryVoiceover();
    this.mode = 'none';
    this.slides = [];
    this.slideIndex = 0;
    this.onCompleteCb = undefined;
    this.epilogueReport = null;
    this.overlayEl.classList.add('hidden');
    this.slideStageEl.classList.remove('hidden');
    this.creditsStageEl.classList.add('hidden');
    if (restoreAudioAndState) {
      this.audio.setCutsceneActive(false);
      this.state.setCutsceneActive(false);
    }
  }

  public stop(): void {
    if (this.mode === 'none') return;
    this.stopInternal(true);
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown, { capture: true });
    this.stopInternal(this.mode !== 'none');
    this.overlayEl.remove();
  }
}
