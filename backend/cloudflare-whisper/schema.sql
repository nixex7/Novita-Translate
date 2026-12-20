CREATE TABLE IF NOT EXISTS transcription_rate_limits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  video_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transcription_ip_time ON transcription_rate_limits(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_transcription_ip_video_time ON transcription_rate_limits(ip_hash, video_id, created_at);
