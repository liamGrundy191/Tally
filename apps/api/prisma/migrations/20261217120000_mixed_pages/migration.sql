-- Mixed pages refused, and the ink beside each page's slips noted (D77).
ALTER TABLE "Upload" ADD COLUMN "mixedPages" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN "inkMm2" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
