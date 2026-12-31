# راهنمای پشتیبان تنظیمات Cloudflare برای VERQIVIA

## چه چیزی تهیه می‌شود؟
Workflow دستی/خودکار `Build encrypted VERQIVIA Cloudflare configuration backup` یک نسخه رمزگذاری‌شده از موارد زیر تهیه می‌کند:
- اطلاعات پایه Zone دامنه `verqivia.ir`
- رکوردهای DNS موجود در زمان اجرا
- فراداده و فهرست نام/نوع Bindingهای Worker با حذف مقادیر
- مسیرهای متصل به Worker

خروجی شامل مقدار API Token، مقدار Secretهای Worker، مقدار متغیرهای محیطی یا کلید خصوصی نیست. فایل با همان Secret اختصاصی `VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE` رمزگذاری می‌شود و صحت رمزگذاری با رمزگشایی آزمایشی و مقایسه بررسی می‌شود.

## اجرای خودکار و دستی
این Workflow هم از طریق `Run workflow` قابل اجراست و هم پس از تغییر فایل Workflow یا `scripts/backup_crypto.py` در شاخه `main` به‌طور خودکار اجرا می‌شود.

اجرای موفق زنده در ۳۱ دسامبر ۲۰۲۶: [Run #52933172941](https://github.com/asnad68/VERQIVIA/actions/runs/52933172941).
- Artifact ID: `18316685936`
- نام Artifact: `VERQIVIA-Cloudflare-config-encrypted-backup`
- SHA-256 فایل ZIP: `75d8b5916d7baaf949bcea97f0a546f9bfbe0eb726780e3fb9ae34f999096646`
- تاریخ انقضا: ۳۱ مارس ۲۰۲۷

برای اجرای دستی: در GitHub مخزن VERQIVIA به Actions برو، Workflow را انتخاب کن و روی `Run workflow` کلیک کن. پس از موفقیت، Artifact را دانلود کن. فایل را در فضای مالکانه و محدودشده خارج از GitHub نگه دار و عبارت رمز را جداگانه ذخیره کن.
صفحه مستقیم: https://github.com/asnad68/VERQIVIA/actions/workflows/cloudflare-config-encrypted-backup.yml

## مجوزهای لازم
برای این Workflow از Secret جداگانهٔ GitHub با نام `CLOUDFLARE_BACKUP_API_TOKEN` استفاده می‌شود. این توکن فقط برای پشتیبان‌گیری تنظیمات Cloudflare است و نباید جایگزین `CLOUDFLARE_API_TOKEN` شود؛ توکن دوم ممکن است برای استقرار Worker و پشتیبان D1 لازم باشد.

توکن پشتیبان‌گیری باید فقط این مجوزهای خواندنی را داشته باشد:
- Account policy: `Workers Scripts — Read`
- Zone policy برای دامنهٔ `verqivia.ir`: `Zone — Read`، `DNS — Read` و `Workers Routes — Read`

در محدودهٔ Account فقط حسابی را انتخاب کن که Worker پروژه در آن قرار دارد و در محدودهٔ Zone فقط دامنهٔ `verqivia.ir` را انتخاب کن. به این توکن مجوز D1، Write یا Edit نده. اگر اجرا به‌علت مجوز متوقف شد، فقط متن خطا را بدون اطلاعات محرمانه گزارش کن. مقدار هیچ توکنی را در گفتگو کپی نکن.

## محدودیت‌های مهم
- این فایل جایگزین نسخه پشتیبان سورس‌کد یا SQL پایگاه داده D1 نیست؛ هر سه لازم‌اند.
- این فایل تنظیمات Dashboard سرویس Resend را صادر نمی‌کند. وضعیت دامنه و فرستنده در Resend باید جداگانه بررسی شود؛ کلید Resend هرگز در فایل پشتیبان قرار نمی‌گیرد.
- GitHub Actions artifact فقط ۹۰ روز نگه داشته می‌شود. پس از اجرای موفق، فایل را دانلود و در محل‌های مستقل نگهداری کن.
- قبل از Restore، محتوا را فقط در محیط بازیابی جداگانه بررسی کن. فایل‌های پشتیبان را مستقیماً روی سرویس تولیدی بازیابی نکن.
- این workflow فقط از APIهای خواندنی استفاده می‌کند و هیچ DNS، Worker، دامنه یا سرویس زنده‌ای را تغییر نمی‌دهد. اجرای خودکار تنها هنگام تغییر فایل Workflow یا ابزار رمزگذاری در `main` انجام می‌شود.
- اجرای موفق خروجی را اثبات می‌کند، نه بازیابی کامل را. بازسازی تنظیمات باید در محیط جداگانه آزمایش شود.


## قالب رمزگذاری جدید V2

نسخه‌های تازهٔ پشتیبان پیکربندی Cloudflare با قالب نسخه‌دار VERQIVIA V2 و AES-256-GCM رمزگذاری می‌شوند. این روش علاوه بر محرمانگی، اصالت فایل و دستکاری‌نشدن آن را با authentication tag بررسی می‌کند. مانیفست نام الگوریتم و نسخه را اعلام می‌کند؛ مقدار گذرواژه یا Secret داخل artifact قرار نمی‌گیرد.

رمزگشایی را فقط روی محیط مورداعتماد انجام دهید:

```bash
python scripts/backup_crypto.py decrypt \
  --input VERQIVIA-Cloudflare-config.v2.enc \
  --output cloudflare-config.json \
  --passphrase-env VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE
```

فایل‌های V1 قدیمی تغییر نکرده‌اند و باید طبق قالب قدیمی خود رمزگشایی شوند.

## اعتبارسنجی بازیابی ورودی پشتیبان

پس از اجرای موفق workflow پشتیبان‌گیری در شاخه main، workflow زیر خودکار اجرا می‌شود:

https://github.com/asnad68/VERQIVIA/actions/workflows/cloudflare-config-recovery-validation.yml

این بررسی checksum و manifest را کنترل می‌کند، فایل رمزگذاری‌شده را با Secret گذرواژه در یک پوشه موقت رمزگشایی می‌کند، ساختار فرادادهٔ Zone/DNS/Worker را اعتبارسنجی می‌کند و فقط گزارش شمارشیِ بدون مقادیر DNS یا شناسه‌های منابع را نگه می‌دارد. فایل رمزگشایی‌شده بارگذاری نمی‌شود و منابع Cloudflare تغییر نمی‌کنند.

**محدودیت مهم:** موفقیت این workflow اثبات بازیابی کامل Cloudflare نیست. برای بازیابی واقعی باید Worker موقت، D1 آزمایشی، اسرار ساختگی و محیط غیرتولیدی جداگانه وجود داشته باشد. تا پیش از اجرای آن آزمون، وضعیت بازسازی کامل همچنان باز است. هرگز توکن خواندنی CLOUDFLARE_BACKUP_API_TOKEN را به مجوز Write ارتقا ندهید.
