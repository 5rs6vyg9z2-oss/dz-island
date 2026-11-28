import { describe, expect, test } from 'bun:test';
import { retainMedia, type MediaInfo } from '../../src/music/mediaContinuity';

const playing: MediaInfo = {
  title: 'Track A', artist: 'Artist', source_id: 'player-a', has_media: true,
  is_playing: true, artwork: ['cover-a'], position_ms: 12000, seek_enabled: true,
};
const missing: MediaInfo = { title: '', artist: '', has_media: false, is_playing: false };

describe('media continuity', () => {
  test('keeps metadata but freezes playback when Windows loses the session', () => {
    const result = retainMedia(playing, missing);
    expect(result.title).toBe('Track A');
    expect(result.artwork).toEqual(['cover-a']);
    expect(result.position_ms).toBe(12000);
    expect(result.is_playing).toBe(false);
    expect(result.seek_enabled).toBe(false);
    expect(result.retained).toBe(true);
  });
  test('repeated missing reports do not discard the remembered track', () => {
    const result = retainMedia(retainMedia(playing, missing), missing);
    expect(result.title).toBe('Track A');
    expect(result.retained).toBe(true);
  });
  test('resumes live data automatically when the source returns', () => {
    const result = retainMedia(retainMedia(playing, missing), { ...playing, position_ms: 15000 });
    expect(result.retained).toBe(false);
    expect(result.is_playing).toBe(true);
    expect(result.position_ms).toBe(15000);
  });
  test('does not invent media on an empty startup or after clearing', () => {
    expect(retainMedia(missing, missing).has_media).toBe(false);
  });
  test('keeps an omitted artwork only for the same source and track', () => {
    expect(retainMedia(playing, { ...playing, artwork: undefined }).artwork).toEqual(['cover-a']);
    expect(retainMedia(playing, { ...playing, source_id: 'player-b', artwork: undefined }).artwork).toBeUndefined();
    expect(retainMedia(playing, { ...playing, title: 'Track B', artwork: undefined }).artwork).toBeUndefined();
  });
  test('treats a blank Windows title as unavailable', () => {
    expect(retainMedia(playing, { ...missing, has_media: true, title: '  ' }).retained).toBe(true);
  });
});
