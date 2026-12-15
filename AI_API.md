# API دستیار هوشمند اوج

Endpoint: `POST https://cjukubapascypcwplknx.supabase.co/functions/v1/owj-ai`

Headers: `Content-Type: application/json`, `apikey: <Supabase publishable key>`, `Authorization: Bearer <user access token یا publishable key>`.

Body:

```json
{"message":"وضعیت هواشناسی خراسان جنوبی چطور است؟","history":[]}
```

مدل: `openai/gpt-oss-20b` روی Groq. دسترسی رایگان و سقف‌های مدل تابع محدودیت‌های جاری حساب Groq است.

محدودیت داخلی: حداکثر ۸ درخواست و ۶۴٬۰۰۰ توکن روزانه برای IP، و برای حساب واردشده ۵ درخواست و ۴۰٬۰۰۰ توکن روزانه. برای هر درخواست ۸٬۰۰۰ توکن رزرو و پس از پاسخ، با مقدار واقعی مصرف‌شده جایگزین می‌شود. خروجی حداکثر ۳۵۰ توکن است. کلید Groq فقط در Secret سمت سرور قرار می‌گیرد.

زمینهٔ بازیابی‌شده فقط شامل پست‌های عمومی تأییدشده، گزارش‌های هواشناسی تأییدشده و پیام‌های اتاق عمومی فعال است؛ پیام خصوصی، دایرکت، اطلاعات حساب و داده‌های مدیریتی خوانده نمی‌شوند.

تابع باید با تنظیم `verify_jwt=false` Deploy شود؛ احراز هویت اختیاری کاربر داخل خود تابع بررسی می‌شود و محدودیت IP/حساب نیز مستقل اعمال می‌شود.

برای فعال‌سازی، در Supabase Edge Function Secrets مقدار `GROQ_API_KEY` را تنظیم کن. مقدار اختیاری `OWJ_AI_QUOTA_SECRET` را هم به یک secret تصادفی قوی تنظیم کن. سپس تابع `owj-ai` را Deploy کن. `OWJ_ALLOWED_ORIGIN` باید شامل `https://sadra915.github.io` باشد.
