# ระบบค้นหาเงินมัดจำถังก๊าซรวม (ขส. / ขภ.)

Web Application สำหรับค้นหา ตรวจสอบ และ Export ข้อมูลรายงานเงินมัดจำถังก๊าซจาก Sheet `รวม ขส. ขภ.` (182,297+ รายการ) บน **Cloudflare Workers + Cloudflare D1** พร้อมสคริปต์ Sync ข้อมูลจากไฟล์ Excel บน OneDrive

## โครงสร้างโปรเจกต์
- `db/migrations/0001_init.sql` — Schema ตาราง `deposits`, `deposits_fts` (FTS5), `customers_summary`, `filter_options`, `sync_metadata`, `sync_logs`
- `worker/src/` — Backend API ด้วย Hono (Search, Dealer Summary, CSV Export, Protected Sync Endpoints)
- `web/src/` — Frontend React + Vite + Tailwind CSS v4
- `sync/` — Python ETL & Incremental Diff Sync (`sync_excel.py`, `run_sync.bat`, `watch_sync.bat`)

## การตั้งค่าและ Deploy (Cloudflare Workers + GitHub)

1. **ตั้งค่า Secret บน Cloudflare Worker** (หรือผ่าน Dashboard: Settings → Variables and Secrets):
   ```powershell
   npx wrangler secret put SYNC_API_KEY
   ```
2. **รัน Migration บน D1 Remote**:
   ```powershell
   npm run db:migrate:remote
   ```
3. **เชื่อม GitHub Repo เข้ากับ Cloudflare Workers** (`BbParsa/SearchDepositCylinder`):
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - ตรวจสอบ Binding ใน Worker Settings: D1 Database variable name = `DB` → `searchdepositcylinder-db`

## การ Sync ข้อมูลจากไฟล์ Excel
1. คัดลอก `sync/config.example.json` เป็น `sync/config.json` แล้วใส่ `worker_url` และ `sync_api_key` ให้ตรงกับ Cloudflare Worker
2. ดับเบิลคลิก `sync\run_sync.bat` เพื่อ Sync ข้อมูลขึ้น D1 ทันที (เฉพาะรอบแรกหรือเมื่อมีการเปลี่ยนแปลง >25% จะทำ Full Staging Sync และรอบถัดไปจะส่งเฉพาะ Differential Changes ภายในไม่กี่วินาที)
3. *(ทางเลือก)* ดับเบิลคลิก `sync\watch_sync.bat` เฉพาะช่วงที่เปิดแก้ไขไฟล์ Excel เพื่อให้ตรวจจับและ Sync อัตโนมัติเมื่อกด Save
