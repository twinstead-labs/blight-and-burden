import { EventBus, type BarkPosPayload, type BarkShowPayload } from '../core/EventBus.ts';
import { resolveCachedAssetSrc } from './assetCache.ts';

export class BarkBubbleOverlay {
  private readonly root: HTMLElement;
  private readonly bubbleEl: HTMLElement;
  private readonly portraitEl: HTMLImageElement;
  private readonly speakerEl: HTMLElement;
  private readonly textEl: HTMLElement;

  private lastKey = '';
  private unsubs: Array<() => void> = [];

  constructor(root: HTMLElement) {
    this.root = root;

    this.bubbleEl = document.createElement('div');
    this.bubbleEl.id = 'bark-bubble';
    this.bubbleEl.className = 'bark-bubble hidden';
    this.bubbleEl.setAttribute('role', 'status');
    this.bubbleEl.setAttribute('aria-live', 'polite');
    this.bubbleEl.innerHTML = `
      <img class="bark-portrait" id="bark-portrait" src="" alt="" decoding="async" />
      <div class="bark-body">
        <div class="bark-speaker" id="bark-speaker"></div>
        <div class="bark-text" id="bark-text"></div>
      </div>
      <div class="bark-tail" aria-hidden="true"></div>
    `;

    this.root.appendChild(this.bubbleEl);
    this.portraitEl = this.bubbleEl.querySelector('#bark-portrait')!;
    this.speakerEl = this.bubbleEl.querySelector('#bark-speaker')!;
    this.textEl = this.bubbleEl.querySelector('#bark-text')!;

    this.unsubs.push(
      EventBus.on('bark:show', (p) => this.show(p)),
      EventBus.on('bark:position', (p) => this.updatePosition(p)),
      EventBus.on('bark:clear', () => this.clear())
    );
  }

  private show(payload: BarkShowPayload): void {
    this.lastKey = '';
    const src = resolveCachedAssetSrc(payload.portraitPath);
    if (this.portraitEl.getAttribute('src') !== src) {
      this.portraitEl.src = src;
    }
    this.portraitEl.alt = payload.speakerName;
    this.speakerEl.textContent = payload.speakerName.toUpperCase();
    this.textEl.textContent = payload.text;

    this.bubbleEl.dataset.barkId = payload.id;
    this.bubbleEl.dataset.barkRole = payload.role;
    this.bubbleEl.dataset.barkSpeaker = payload.speakerName;
    this.bubbleEl.classList.remove('hidden');
    this.bubbleEl.classList.add('visible');
  }

  private updatePosition(payload: BarkPosPayload): void {
    if (this.bubbleEl.classList.contains('hidden')) return;
    if (!payload.visible) {
      if (this.lastKey !== 'off') {
        this.lastKey = 'off';
        this.bubbleEl.classList.remove('visible');
      }
      return;
    }

    const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
    const bubbleH = this.bubbleEl.offsetHeight || 60;
    const minY = 74 + bubbleH;
    const maxY = Math.max(minY, vh - 96);

    const cx = Math.round(Math.max(152, Math.min(vw - 152, payload.screenX)));
    const cy = Math.round(Math.max(minY, Math.min(maxY, payload.screenY)));

    const key = `${cx},${cy}`;
    if (this.lastKey === key) return;
    this.lastKey = key;

    if (!this.bubbleEl.classList.contains('visible')) {
      this.bubbleEl.classList.add('visible');
    }
    this.bubbleEl.style.transform = `translate3d(${cx}px, ${cy}px, 0) translate(-50%, -100%)`;
  }

  private clear(): void {
    this.lastKey = '';
    this.bubbleEl.classList.remove('visible');
    this.bubbleEl.classList.add('hidden');
    delete this.bubbleEl.dataset.barkId;
    delete this.bubbleEl.dataset.barkRole;
    delete this.bubbleEl.dataset.barkSpeaker;
  }

  public destroy(): void {
    this.unsubs.forEach((fn) => fn());
    this.unsubs = [];
    this.bubbleEl.remove();
  }
}
