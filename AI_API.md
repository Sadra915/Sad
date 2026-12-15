# API دستیار هوشمند اوج

Endpoint: `POST https://cjukubapascypcwplknx.supabase.co/functions/v1/owj-ai`

Headers: `Content-Type: application/json`, `apikey: <Supabase publishable key>`, `Authorization: Bearer <user access token یا publishable key>`.

Body:

```json
{"message":"وضعیت هواشناسی خراسان جنوبی چطور است؟","history":[]}
```

مدل: `openai/gpt-oss-20b` روی Groq؛ مدل کم‌هزینه با سقف‌های رایگان وابسته به حساب Groq.

محدودیت داخلی: حداکثر ۱۲ درخواست و ۵۴٬۰۰۰ توکن رزروشده در روز برای هر IP؛ حساب عادی ۵ درخواست و ۲۲٬۵۰۰ توکن و حساب پرمیوم ۱۲ درخواست و ۵۴٬۰۰۰ توکن در روز. برای هر درخواست ۴٬۵۰۰ توکن رزرو و پس از پاسخ با مصرف واقعی جایگزین می‌شود. سقف سراسری سرویس ۱۹۰٬۰۰۰ توکن در روز و یک درخواست در دقیقه است. خروجی حداکثر ۳۵۰ توکن است. کلیدهای ارائه‌دهنده فقط در Secrets سمت سرور قرار می‌گیرند.

برای هر سؤال، دستیار پست‌های عمومی تأییدشده و برای کاربر واردشده پیام‌های مرتبط از اتاق‌های عمومی فعال را جست‌وجو می‌کند و گزارش‌های هواشناسی تأییدشده را هم می‌خواند. برای شهرهای شناخته‌شدهٔ خراسان جنوبی، پیش‌بینی سه‌روزه را از Open-Meteo، کیفیت هوا و گردوغبار را از Open-Meteo Air Quality، و یک مقایسهٔ مستقل را از MET Norway دریافت می‌کند. اگر `WEATHERAPI_KEY` تنظیم شده باشد، WeatherAPI.com نیز به‌عنوان منبع سوم استفاده می‌شود. منابع و زمان دریافت جداگانه گزارش می‌شوند؛ دادهٔ مدل‌ها جایگزین هشدار رسمی سازمان هواشناسی ایران نیست. پیام خصوصی، دایرکت، اطلاعات حساب و داده‌های مدیریتی خوانده نمی‌شوند.

تابع باید با `verify_jwt=false` Deploy شود؛ احراز هویت اختیاری کاربر داخل تابع بررسی و سهمیهٔ IP/حساب/کل سرویس مستقل اعمال می‌شود.

برای فعال‌سازی، در Supabase → Edge Functions → Secrets این مقادیر را اضافه کن:
- `GROQ_API_KEY`: کلید رایگان Groq از https://console.groq.com/keys
- `WEATHERAPI_KEY`: اختیاری؛ کلید WeatherAPI از https://www.weatherapi.com/signup برای منبع سوم. Open-Meteo و MET Norway بدون کلید استفاده می‌شوند.
- `OWJ_AI_QUOTA_SECRET`: یک secret تصادفی قوی
- `OWJ_ALLOWED_ORIGIN`: مقدار `https://sadra915.github.io`

سپس تابع `owj-ai` را Deploy کن. کلیدها را در فایل‌های HTML/JS یا مخزن GitHub قرار نده.


## منابع هواشناسی نسخهٔ ۷٫۱
- Open-Meteo Forecast و Geocoding برای وضعیت فعلی و پیش‌بینی سه‌روزه.
- Open-Meteo Air Quality برای PM10، PM2.5، گردوغبار و شاخص کیفیت هوا.
- MET Norway Locationforecast برای مقایسهٔ مستقل دما، رطوبت، باد و بارش ساعت بعد.
- WeatherAPI.com در صورت تنظیم کلید اختیاری، برای پیش‌بینی و هشدارهای ارائه‌دهنده.
