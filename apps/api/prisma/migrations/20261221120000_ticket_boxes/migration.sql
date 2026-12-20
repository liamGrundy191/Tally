-- Ticket boxes the agency names (D79): the 57 tick becomes the first box, Morning is added, and the
-- typed morning hours (D66) go. All in one transaction: an update either moves everything or nothing.
BEGIN;

-- Typed morning hours are dropped; none were expected. If there are any, stop rather than lose them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MorningHours") THEN
    RAISE EXCEPTION 'Typed morning hours exist: add them as ticket boxes before updating (D79).';
  END IF;
END $$;

CREATE TABLE "TicketBox" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "heading" TEXT NOT NULL,
    CONSTRAINT "TicketBox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TicketBox_name_key" ON "TicketBox"("name");
CREATE UNIQUE INDEX "TicketBox_heading_key" ON "TicketBox"("heading");

CREATE TABLE "BoxEntry" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "boxId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "spellings" TEXT[],
    CONSTRAINT "BoxEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BoxEntry_boxId_name_key" ON "BoxEntry"("boxId", "name");
ALTER TABLE "BoxEntry" ADD CONSTRAINT "BoxEntry_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "TicketBox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Boxes are ordered by when they were made: Morning first keeps the totals sheet רגיל | בוקר | *57.
INSERT INTO "TicketBox" ("id", "createdAt", "updatedAt", "name", "heading") VALUES
  (gen_random_uuid(), CURRENT_TIMESTAMP - INTERVAL '1 second', CURRENT_TIMESTAMP, 'Morning', 'בוקר'),
  (gen_random_uuid(), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, '57 rate', '*57');

-- The 57 list becomes the 57 box's list.
INSERT INTO "BoxEntry" ("id", "boxId", "name", "spellings")
SELECT gen_random_uuid(), b."id", l."name", l."spellings"
FROM "ListEntry" l, "TicketBox" b
WHERE l."kind" = 'rate57' AND b."heading" = '*57';
DELETE FROM "ListEntry" WHERE "kind" = 'rate57';

-- A ticket's 57 tick becomes the 57 box; "saved by a person" carries over.
ALTER TABLE "Ticket" ADD COLUMN "boxId" UUID, ADD COLUMN "boxSaved" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Ticket" SET "boxSaved" = "rate57" IS NOT NULL,
  "boxId" = CASE WHEN "rate57" THEN (SELECT "id" FROM "TicketBox" WHERE "heading" = '*57') END;
ALTER TABLE "Ticket" DROP COLUMN "rate57";
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "TicketBox"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- rate57 leaves the list kinds (its rows are gone above).
CREATE TYPE "ListKind_new" AS ENUM ('workplace', 'name');
ALTER TABLE "ListEntry" ALTER COLUMN "kind" TYPE "ListKind_new" USING ("kind"::text::"ListKind_new");
ALTER TYPE "ListKind" RENAME TO "ListKind_old";
ALTER TYPE "ListKind_new" RENAME TO "ListKind";
DROP TYPE "ListKind_old";

DROP TABLE "MorningHours";

COMMIT;
