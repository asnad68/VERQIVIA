# راهنمای پشتیبان تنظیمات Cloudflare برای VERQIVIA

## چه چیزی تهیه می‌شود؟
Workflow دستی `Build encrypted VERQIVIA Cloudflare configuration backup` یک نسخه رمزگذاری‌شده از موارد زیر تهیه می‌کند:
- اطلاعات پایه Zone دامنه `verqivia.ir`
- رکوردهای DNS موجود در زمان اجرا
- فراداده و فهرست نام/نوع Bindingهای Worker با حذف مقادیر
- مسیرهای متصل به Worker

خروجی شامل مقدار API Token، مقدار Secretهای Worker، مقدار متغیرهای محیطی یا کلید خصوصی نیست. فایل با همان Secret اختصاصی `VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE` رمزگذاری می‌شود و صحت رمزگذاری با رمزگشایی آزمایشی و مقایسه بررسی می‌شود.

## اجرای دستی
۱. در GitHub مخزن VERQIVIA، به Actions برو.
۲. گزینه `Build encrypted VERQIVIA Cloudflare configuration backup` را انتخاب کن.
۳. روی Run workflow و سپس Run workflow کلیک کن.
۴. اگر اجرا موفق شد، Artifact با نام `VERQIVIA-Cloudflare-config-encrypted-backup` را دانلود کن.
۵. ZIP را در دو محل مستقل نگه دار؛ عبارت رمز را جداگانه ذخیره کن.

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
- این workflow به‌صورت دستی اجرا می‌شود و هیچ DNS، Worker، دامنه یا سرویس زنده‌ای را تغییر نمی‌دهد.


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
