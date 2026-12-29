ALTER TABLE "Invoice" ADD COLUMN "transferredToInvoiceId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "transferredAt" TIMESTAMP(3);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_transferredToInvoiceId_fkey" FOREIGN KEY ("transferredToInvoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
