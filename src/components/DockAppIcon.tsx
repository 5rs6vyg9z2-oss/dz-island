import { useState } from 'react';

type IconPixels = 'empty' | 'solid' | 'transparent';
const iconPixelsCache = new Map<string, IconPixels>();

function inspectIcon(img: HTMLImageElement): IconPixels {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'transparent';
    ctx.drawImage(img, 0, 0, 16, 16);
    const pixels = ctx.getImageData(0, 0, 16, 16).data;
    if ([0, 15, 240, 255].every(index => pixels[index * 4 + 3] > 235)) return 'solid';
    for (let alpha = 3; alpha < pixels.length; alpha += 4) {
      if (pixels[alpha] > 0) return 'transparent';
    }
    return 'empty';
  } catch {
    return 'transparent';
  }
}

export function DockAppIcon({ sources, alt, isIslandApp }: { sources: string[]; alt: string; isIslandApp: boolean }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string>();
  const src = sources.find(source => !failed.includes(source) && iconPixelsCache.get(source) !== 'empty');
  const ready = src !== undefined && src === loaded;
  const solid = ready && iconPixelsCache.get(src) === 'solid';
  return (
    <>
      {!ready && <div className="fallback-icon" role="img" aria-label={alt}>{alt.trim().charAt(0) || '•'}</div>}
      {src && <img
        key={src}
        src={src}
        alt={alt}
        className={isIslandApp ? 'dz-island-icon-img' : solid ? 'solid-icon' : ''}
        style={{ display: ready ? undefined : 'none' }}
        draggable={false}
        onError={() => setFailed(previous => [...previous, src])}
        onLoad={(event) => {
          const pixels = iconPixelsCache.get(src) ?? inspectIcon(event.currentTarget);
          iconPixelsCache.set(src, pixels);
          if (pixels === 'empty') {
            setFailed(previous => [...previous, src]);
          } else {
            setLoaded(src);
          }
        }}
      />}
    </>
  );
}
