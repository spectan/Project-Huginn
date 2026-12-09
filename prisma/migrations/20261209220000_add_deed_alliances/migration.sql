-- AlterTable
ALTER TABLE "deeds" ADD COLUMN "alliance" TEXT;

-- CreateTable
CREATE TABLE "deed_alliances" (
    "id" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deed_alliances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "deed_alliances_mapId_name_key" ON "deed_alliances"("mapId", "name");

-- AddForeignKey
ALTER TABLE "deed_alliances" ADD CONSTRAINT "deed_alliances_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "maps"("id") ON DELETE CASCADE ON UPDATE CASCADE;
