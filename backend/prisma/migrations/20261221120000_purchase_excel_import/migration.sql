-- AlterTable
ALTER TABLE "products" ADD COLUMN     "attributes" JSONB,
ADD COLUMN     "supplier_code" TEXT;

-- AlterTable
ALTER TABLE "purchase_receipts" ADD COLUMN     "payment_due_date" TIMESTAMP(3),
ADD COLUMN     "source_file_hash" TEXT,
ADD COLUMN     "source_file_name" TEXT,
ADD COLUMN     "supplier_doc_date" TIMESTAMP(3),
ADD COLUMN     "supplier_doc_number" TEXT;

-- CreateTable
CREATE TABLE "supplier_product_codes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "supplier_code" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_product_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_templates" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "header_row" INTEGER NOT NULL DEFAULT 1,
    "sheet_name" TEXT,
    "column_map" JSONB NOT NULL,
    "name_template" JSONB NOT NULL,
    "extra_labels" JSONB,
    "currency" TEXT,
    "vat_included" BOOLEAN NOT NULL DEFAULT false,
    "default_unit" TEXT,
    "default_product_type" TEXT,
    "category_id" TEXT,
    "synonyms" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_import_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_sessions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT,
    "supplier_id" TEXT,
    "warehouse_id" TEXT,
    "template_id" TEXT,
    "receipt_id" TEXT,
    "split_group_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'MAPPING',
    "progress" INTEGER NOT NULL DEFAULT 100,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "file_mime" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "file_data" BYTEA,
    "sheets" JSONB NOT NULL DEFAULT '[]',
    "sheet_name" TEXT,
    "header_row" INTEGER NOT NULL DEFAULT 1,
    "headers" JSONB NOT NULL DEFAULT '[]',
    "sample_rows" JSONB NOT NULL DEFAULT '[]',
    "column_map" JSONB NOT NULL DEFAULT '{}',
    "name_template" JSONB NOT NULL DEFAULT '["name","color","size","variant"]',
    "extra_labels" JSONB NOT NULL DEFAULT '{}',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "supplier_doc_number" TEXT,
    "supplier_doc_date" TIMESTAMP(3),
    "file_total_amount" DECIMAL(15,2),
    "detected_currencies" JSONB NOT NULL DEFAULT '[]',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "matched_count" INTEGER NOT NULL DEFAULT 0,
    "new_count" INTEGER NOT NULL DEFAULT 0,
    "ambiguous_count" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "excluded_count" INTEGER NOT NULL DEFAULT 0,
    "result_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_import_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_rows" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "row_no" INTEGER NOT NULL,
    "raw_json" JSONB NOT NULL,
    "parsed_json" JSONB NOT NULL,
    "display_name" TEXT NOT NULL DEFAULT '',
    "normalized_name" TEXT NOT NULL DEFAULT '',
    "match_status" TEXT NOT NULL DEFAULT 'NEW',
    "product_id" TEXT,
    "candidates" JSONB NOT NULL DEFAULT '[]',
    "errors" JSONB NOT NULL DEFAULT '[]',
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_import_files" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "receipt_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_import_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_product_codes_tenant_id_product_id_idx" ON "supplier_product_codes"("tenant_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_product_codes_tenant_id_supplier_id_supplier_code_key" ON "supplier_product_codes"("tenant_id", "supplier_id", "supplier_code");

-- CreateIndex
CREATE INDEX "purchase_import_templates_tenant_id_supplier_id_idx" ON "purchase_import_templates"("tenant_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_import_sessions_receipt_id_key" ON "purchase_import_sessions"("receipt_id");

-- CreateIndex
CREATE INDEX "purchase_import_sessions_tenant_id_status_idx" ON "purchase_import_sessions"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "purchase_import_sessions_tenant_id_file_hash_idx" ON "purchase_import_sessions"("tenant_id", "file_hash");

-- CreateIndex
CREATE INDEX "purchase_import_sessions_tenant_id_created_at_idx" ON "purchase_import_sessions"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "purchase_import_rows_tenant_id_session_id_match_status_idx" ON "purchase_import_rows"("tenant_id", "session_id", "match_status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_import_rows_session_id_row_no_key" ON "purchase_import_rows"("session_id", "row_no");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_import_files_receipt_id_key" ON "purchase_import_files"("receipt_id");

-- CreateIndex
CREATE INDEX "purchase_import_files_tenant_id_file_hash_idx" ON "purchase_import_files"("tenant_id", "file_hash");

-- CreateIndex
CREATE INDEX "products_tenant_id_supplier_code_idx" ON "products"("tenant_id", "supplier_code");

-- CreateIndex
CREATE INDEX "purchase_receipts_tenant_id_source_file_hash_idx" ON "purchase_receipts"("tenant_id", "source_file_hash");

-- AddForeignKey
ALTER TABLE "supplier_product_codes" ADD CONSTRAINT "supplier_product_codes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product_codes" ADD CONSTRAINT "supplier_product_codes_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "counterparties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product_codes" ADD CONSTRAINT "supplier_product_codes_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_templates" ADD CONSTRAINT "purchase_import_templates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_templates" ADD CONSTRAINT "purchase_import_templates_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "counterparties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_sessions" ADD CONSTRAINT "purchase_import_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_sessions" ADD CONSTRAINT "purchase_import_sessions_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "counterparties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_sessions" ADD CONSTRAINT "purchase_import_sessions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "purchase_import_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_sessions" ADD CONSTRAINT "purchase_import_sessions_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "purchase_receipts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_rows" ADD CONSTRAINT "purchase_import_rows_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "purchase_import_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_rows" ADD CONSTRAINT "purchase_import_rows_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_files" ADD CONSTRAINT "purchase_import_files_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_import_files" ADD CONSTRAINT "purchase_import_files_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "purchase_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

