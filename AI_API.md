# API دستیار هوشمند اوج

Endpoint: `POST https://cjukubapascypcwplknx.supabase.co/functions/v1/owj-ai`

Headers: `Content-Type: application/json`, `apikey: <Supabase publishable key>`, `Authorization: Bearer <user access token یا publishable key>`.

Body:

```json
{"message":"وضعیت هواشناسی خراسان جنوبی چطور است؟","history":[]}
```

مدل: `openai/gpt-oss-20b` روی Groq؛ مدل کم‌هزینه با سقف‌های رایگان وابسته به حساب Groq.

محدودیت داخلی: حداکثر ۱۲ درخواست و ۵۴٬۰۰۰ توکن رزروشده در روز برای هر IP؛ حساب عادی ۵ درخواست و ۲۲٬۵۰۰ توکن و حساب پرمیوم ۱۲ درخواست و ۵۴٬۰۰۰ توکن در روز. برای هر درخواست ۴٬۵۰۰ توکن رزرو و پس از پاسخ با مصرف واقعی جایگزین می‌شود. سقف سراسری سرویس ۱۹۰٬۰۰۰ توکن در روز و یک درخواست در دقیقه است. خروجی حداکثر ۳۵۰ توکن است. کلیدهای ارائه‌دهنده فقط در Secrets سمت سرور قرار می‌گیرند.

برای هر سؤال، دستیار پست‌های عمومی تأییدشده و برای کاربر واردشده پیام‌های مرتبط از اتاق‌های عمومی فعال را جست‌وجو می‌کند و گزارش‌های هواشناسی تأییدشده را هم می‌خواند. برای شهرهای شناخته‌شدهٔ خراسان جنوبی، وضعیت فعلی و پیش‌بینی سه‌روزه را از WeatherAPI.com می‌گیرد. این داده پیش‌بینی ارائه‌دهنده است و جایگزین هشدار رسمی سازمان هواشناسی ایران نیست. پیام خصوصی، دایرکت، اطلاعات حساب و داده‌های مدیریتی خوانده نمی‌شوند.

تابع باید با `verify_jwt=false` Deploy شود؛ احراز هویت اختیاری کاربر داخل تابع بررسی و سهمیهٔ IP/حساب/کل سرویس مستقل اعمال می‌شود.

برای فعال‌سازی، در Supabase → Edge Functions → Secrets این مقادیر را اضافه کن:
- `GROQ_API_KEY`: کلید رایگان Groq از https://console.groq.com/keys
- `WEATHERAPI_KEY`: کلید رایگان WeatherAPI از https://www.weatherapi.com/signup
- `OWJ_AI_QUOTA_SECRET`: یک secret تصادفی قوی
- `OWJ_ALLOWED_ORIGIN`: مقدار `https://sadra915.github.io`

سپس تابع `owj-ai` را Deploy کن. کلیدها را در فایل‌های HTML/JS یا مخزن GitHub قرار نده.
