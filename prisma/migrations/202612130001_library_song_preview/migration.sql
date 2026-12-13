CREATE TABLE "library_song_previews" (
  "visitorHash" TEXT PRIMARY KEY,
  "songId" TEXT NOT NULL,
  "claimedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "library_song_previews" ENABLE ROW LEVEL SECURITY;
