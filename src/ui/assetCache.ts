import { ENEMY_PORTRAIT_SLOTS, SKILL_ICON_SLOTS } from '../data/combatArtSlots.ts';
import { ITEM_CATALOG } from '../data/items.ts';
import { SPECIALISTS } from '../data/specialists.ts';

const sharedDataUrlCache = new Map<string, string>();
let preloadStarted = false;

export function cleanAssetKey(relPath: string): string {
  return relPath.replace(/^\.\//, '').replace(/^\//, '');
}

export function resolvePublicAssetUrl(relPath: string): string {
  const metaEnv = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  const base = (metaEnv?.BASE_URL ?? './').replace(/\/?$/, '/');
  return `${base}${cleanAssetKey(relPath)}`;
}

export function resolveCachedAssetSrc(relPath: string): string {
  const key = cleanAssetKey(relPath);
  return sharedDataUrlCache.get(key) ?? resolvePublicAssetUrl(relPath);
}

/**
 * Hydrates any existing <img> elements with data-asset-key or data-asset from cache.
 */
export function hydrateCachedImages(containerEl?: ParentNode): void {
  const root = containerEl ?? (typeof document !== 'undefined' ? document : undefined);
  if (!root) return;
  root.querySelectorAll<HTMLImageElement>('img[data-asset-key], img[data-asset]').forEach((img) => {
    const rawKey = img.dataset.assetKey ?? img.dataset.asset;
    if (!rawKey) return;
    const dataUrl = sharedDataUrlCache.get(cleanAssetKey(rawKey));
    if (dataUrl && img.src !== dataUrl) {
      img.src = dataUrl;
    }
  });
}

/**
 * Preloads all item icons & crew portraits into a single shared DataURL cache so toggling
 * GFX quality or re-rendering modals/drawers never loses image sources.
 */
export function preloadAllUiAssets(containerEl?: ParentNode): void {
  if (typeof fetch === 'undefined' || typeof FileReader === 'undefined') return;
  if (preloadStarted) {
    hydrateCachedImages(containerEl);
    return;
  }
  preloadStarted = true;

  const paths = new Set<string>();
  for (const def of Object.values(ITEM_CATALOG)) {
    paths.add(def.iconPath);
  }
  for (const sp of Object.values(SPECIALISTS)) {
    paths.add(sp.portraitPath);
  }
  for (const ep of Object.values(ENEMY_PORTRAIT_SLOTS)) {
    if (ep.activeUrl) paths.add(ep.activeUrl);
  }
  for (const sk of Object.values(SKILL_ICON_SLOTS)) {
    if (sk.activeUrl) paths.add(sk.activeUrl);
  }

  for (const relPath of paths) {
    const key = cleanAssetKey(relPath);
    if (sharedDataUrlCache.has(key)) continue;
    const url = resolvePublicAssetUrl(relPath);
    void fetch(url)
      .then(async (resp) => {
        if (!resp.ok) return;
        const blob = await resp.blob();
        if (!blob.type.startsWith('image/')) return;
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (!dataUrl) return;
        sharedDataUrlCache.set(key, dataUrl);
        hydrateCachedImages(typeof document !== 'undefined' ? document : containerEl);
      })
      .catch(() => {});
  }
}
