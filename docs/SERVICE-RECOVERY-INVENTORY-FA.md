# فهرست تنظیمات و بازیابی سرویس‌های آنلاین VERQIVIA

این سند از فایل‌های مخزن و Workflowهای فعلی پروژه تهیه شده است. این یک فهرست بازیابیِ تنظیمات شناخته‌شده است؛ به معنی خروجی کامل از Dashboard سرویس‌دهندگان نیست.

## ۱) GitHub و وب‌سایت

- مخزن: https://github.com/asnad68/VERQIVIA
- شاخهٔ اصلی: `main`
- وب‌سایت عمومی: https://verqivia.ir/
- منبع انتشار: GitHub Pages
- فایل پیکربندی انتشار: `.github/workflows/deploy-pages.yml`
- دامنهٔ سایت در پیکربندی محتوا/صفحات ثبت شده است؛ بعد از بازیابی باید Custom domain و وضعیت Pages در GitHub بازبینی شود.

## ۲) Cloudflare Worker و D1

تنظیمات ثبت‌شده در مخزن:

- Worker name: `verqivia-company-review`
- فایل Worker: `workers/company-review/index.mjs`
- D1 database: `verqivia-company-review-db`
- D1 binding: `DB`
- migrations: `workers/company-review/migrations/`
- پیکربندی: `wrangler.toml`
- Worker URL: `https://verqivia-company-review.asnad-jajarm.workers.dev`
- سایت مجاز برای CORS در فایل پیکربندی: `https://verqivia.ir`, `https://www.verqivia.ir`, و دامنهٔ قدیمی GitHub Pages.
- وضعیت‌های ثبت‌شده در Wrangler: سازمان‌محور فعال؛ تأیید عمومی شرکت‌ها همچنان خاموش.

در فایل `wrangler.toml` شناسهٔ D1 به‌صورت جای‌نگهدار ثبت شده است. در زمان Deploy، Workflow آن را از Cloudflare پیدا می‌کند. شناسهٔ واقعی و جزئیات حساب باید از حساب مالک Cloudflare دوباره تأیید شود.

## ۳) Secretهای موردنیاز GitHub Actions

Workflow استقرار فعلی به نام‌های زیر ارجاع می‌دهد. این فهرست فقط نام‌ها را نشان می‌دهد، نه مقدار محرمانهٔ آن‌ها:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `RESEND_API_KEY`
- `NOTHING_COMPANY_REVIEW_ADMIN_TOKEN`
- `NOTHING_COMPANY_REVIEW_SECRET`
- `NOTHING_EMAIL_TEST_RECIPIENT`

برای پشتیبان D1 یک Secret مستقل نیز لازم است:

- `VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE`

برای پشتیبان تنظیمات Cloudflare نیز یک توکن فقط‌خواندنی جداگانه لازم است:

- `CLOUDFLARE_BACKUP_API_TOKEN`

این توکن جداگانه است و نباید جایگزین `CLOUDFLARE_API_TOKEN` شود؛ توکن اصلی ممکن است برای استقرار Worker و پشتیبان D1 لازم باشد.

مقادیر هیچ‌یک از این Secretها در ZIP، Manifest یا مخزن ثبت نمی‌شوند. مالک حساب باید آن‌ها را در Password Manager نگهداری کند و در صورت بازیابی مستقیم در GitHub Actions و Cloudflare وارد کند.

## ۴) Secretهای Worker

Workflow استقرار این مقادیر را به‌عنوان Secret در Worker تنظیم می‌کند:

- `RESEND_API_KEY`
- `NOTHING_COMPANY_REVIEW_ADMIN_TOKEN`
- `NOTHING_COMPANY_REVIEW_SECRET`
- `NOTHING_EMAIL_TEST_RECIPIENT`

مقدار واقعی Secretهای Worker از این سند قابل استخراج نیست. این مقادیر باید از منبع امن مالک حساب دوباره ثبت شوند.

## ۵) Resend و ایمیل

تنظیمات غیرمحرمانهٔ موجود در Wrangler:

- فرستنده: `VERQIVIA <notifications@mail.verqivia.ir>`
- دامنهٔ ارسال: `mail.verqivia.ir`
- Secret ارسال ایمیل: `RESEND_API_KEY`

رکوردهای واقعی DNS شامل SPF، DKIM، MX یا سایر رکوردهای لازم از این مخزن استخراج نمی‌شوند. هنگام بازیابی، وضعیت دامنه و رکوردهای موردنیاز را در پنل رسمی DNS و Resend بررسی کن. رکورد تازه‌ای را بر اساس حدس ایجاد یا حذف نکن.

## ۶) نسخهٔ پشتیبان رمزگذاری‌شدهٔ تنظیمات Cloudflare

Workflow دستی: `.github/workflows/cloudflare-config-encrypted-backup.yml`

این Workflow یک Artifact رمزگذاری‌شده از فرادادهٔ Zone، رکوردهای DNS، فرادادهٔ تنظیمات Worker و مسیرهای Worker تهیه می‌کند. مقدار متغیرها و Secretها عمداً حذف می‌شود. از همان عبارت رمز `VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE` استفاده می‌کند و فایل خروجی باید پس از اجرا از Artifact دانلود و در دو محل مستقل نگهداری شود. به توکن Cloudflare مجوزهای خواندنی Zone، DNS، Workers Scripts و Workers Routes نیاز دارد؛ اگر توکن فعلی این مجوزها را ندارد، Workflow با پیام خطا متوقف می‌شود.

این نسخهٔ پشتیبان، تنظیمات Dashboard سرویس Resend یا مقادیر Secretها را صادر نمی‌کند و جای پشتیبان سورس و D1 را نمی‌گیرد.

## ۷) دامنه و DNS

دامنهٔ اصلی پروژه: `verqivia.ir`

این مخزن شامل نسخهٔ قطعی از تمام رکوردهای زندهٔ DNS نیست. برای بازیابی کامل:
- با حساب مالک DNS وارد پنل رسمی شو.
- Zone و رکوردهای موجود را مرور کن.
- قبل از هر تغییر، یک خروجی از رکوردها بگیر.
- مقادیر MX، SPF، DKIM و CNAME سرویس ایمیل را از پنل رسمی Resend بررسی کن.
- رکوردهای TXT مربوط به تأیید مالکیت دامنه را نیز مطابق دستورالعمل ارائه‌دهنده نگه دار.

## ۸) ترتیب پیشنهادی بازیابی

۱. بازیابی مخزن GitHub از نسخهٔ پشتیبان سورس.
۲. بازبینی GitHub Pages و دامنهٔ سفارشی.
۳. بازیابی دسترسی Cloudflare و ثبت Secretهای GitHub Actions از منبع امن مالک حساب.
۴. بازبینی Worker و شناسهٔ D1.
۵. بازیابی D1 از فایل SQL رمزگشایی‌شده در پایگاه آزمایشی و بررسی سلامت داده.
۶. بازبینی Secretهای Worker و ارسال ایمیل آزمایشی فقط با گیرندهٔ رضایت‌داده.
۷. بازبینی DNS و دامنهٔ ایمیل از پنل رسمی ارائه‌دهنده.
۸. بعد از آزمون‌ها، اتصال دامنه و Worker به سرویس بازیابی‌شده طبق تصمیم مسئول مجاز انجام شود.

## هشدار

این سند برای برنامه‌ریزی بازیابی است؛ رمزها یا Secretها را در آن ننویس. نسخهٔ این سند در مخزن عمومی قرار می‌گیرد و هرگز نباید شامل اطلاعات محرمانه شود.
