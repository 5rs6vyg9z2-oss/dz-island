export interface MediaInfo {
  retained?: boolean;
  source_id?: string;
  title: string;
  artist: string;
  is_playing: boolean;
  has_media: boolean;
  artwork?: string[];
  position_ms?: number;
  duration_ms?: number;
  seek_enabled?: boolean;
  position_updated_at?: number;
}

export function retainMedia(previous: MediaInfo, incoming: MediaInfo): MediaInfo {
  if (!incoming.has_media || !incoming.title.trim()) {
    if (!previous.has_media) return incoming;
    return { ...previous, retained: true, is_playing: false, seek_enabled: false };
  }
  const sameTrack = previous.title === incoming.title && previous.artist === incoming.artist
    && previous.source_id === incoming.source_id;
  return {
    ...incoming,
    retained: false,
    artwork: incoming.artwork?.length ? incoming.artwork : sameTrack ? previous.artwork : undefined,
  };
}
