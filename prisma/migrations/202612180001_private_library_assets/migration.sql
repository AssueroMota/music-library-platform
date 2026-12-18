ALTER TABLE "library_assets" ADD COLUMN "ownerId" UUID;
ALTER TABLE "library_assets" ADD CONSTRAINT "library_assets_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "library_assets_ownerId_idx" ON "library_assets"("ownerId");
