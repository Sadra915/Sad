import { createClient } from "@supabase/supabase-js";

const MiB = 1024 * 1024;
const MAX_REQUEST_BYTES = 26 * MiB;
const FREE_IMAGE_BYTES = 15 * MiB;
const PREMIUM_MEDIA_BYTES = 25 * MiB;
const ALLOWED_FOLDERS = new Set(["weather", "posts", "stories", "chat", "avatars", "covers", "ads"]);
const ALLOWED_TYPES = new Set(["image/jpeg","image/png","image/webp","video/mp4","video/webm"]);
const allowedOrigins = new Set(
  (Deno.env.get("OWJ_ALLOWED_ORIGIN") ?? Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io")
    .split(",").map(value => value.trim()).filter(Boolean)
);

function corsHeaders(origin: string | null) {
  const headers: Record<string,string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(req: Request, status: number, body: Record<string,unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {...corsHeaders(req.headers.get("Origin")), "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store"}
  });
}
function secret(name: string): string | null {
  const raw=Deno.env.get(name);
  if (!raw) return null;
  try {
    const value=JSON.parse(raw)?.default;
    if (typeof value==="string" && value) return value;
  } catch { /* legacy single-value secret */ }
  return raw;
}
function matchesSignature(type: string, b: Uint8Array): boolean {
  const ascii=(start:number,count:number)=>String.fromCharCode(...b.slice(start,start+count));
  if (b.length<8) return false;
  switch(type) {
    case "image/jpeg": return b[0]===0xff && b[1]===0xd8 && b[2]===0xff;
    case "image/png": return [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i)=>b[i]===v);
    case "image/webp": return ascii(0,4)==="RIFF" && ascii(8,4)==="WEBP";
    case "video/mp4": return b.length>=12 && ascii(4,4)==="ftyp";
    case "video/webm": return b[0]===0x1a && b[1]===0x45 && b[2]===0xdf && b[3]===0xa3;
    default: return false;
  }
}
function extensionFor(type:string):string {
  return ({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","video/mp4":"mp4","video/webm":"webm"} as Record<string,string>)[type] ?? "";
}

Deno.serve(async (req:Request) => {
  const origin=req.headers.get("Origin");
  if (req.method==="OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response("Origin not allowed",{status:403});
    return new Response("ok",{headers:corsHeaders(origin)});
  }
  if (origin && !allowedOrigins.has(origin)) return json(req,403,{error:"Origin مجاز نیست."});
  if (req.method!=="POST") return json(req,405,{error:"Method not allowed"});
  const contentLength=Number(req.headers.get("Content-Length") ?? 0);
  if (contentLength>MAX_REQUEST_BYTES) return json(req,413,{error:"حجم درخواست بیش از حد مجاز است."});

  try {
    const authorization=req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json(req,401,{error:"برای آپلود رسانه باید وارد حساب شوی."});
    const url=Deno.env.get("SUPABASE_URL");
    const publicKey=secret("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const serverKey=secret("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !publicKey || !serverKey) {
      console.error("Media upload service is missing its server credentials.");
      return json(req,500,{error:"سرویس آپلود رسانه هنوز پیکربندی نشده است."});
    }

    const caller=createClient(url,publicKey,{
      global:{headers:{Authorization:authorization}},
      auth:{autoRefreshToken:false,persistSession:false}
    });
    const {data:callerData,error:callerError}=await caller.auth.getUser();
    if (callerError || !callerData.user) return json(req,401,{error:"نشست کاربری معتبر نیست؛ دوباره وارد شو."});

    const server=createClient(url,serverKey,{auth:{autoRefreshToken:false,persistSession:false}});
    const {data:profile,error:profileError}=await server.from("profiles")
      .select("premium_tick,premium_expires_at").eq("id",callerData.user.id).maybeSingle();
    if (profileError || !profile) {
      console.error("Media entitlement lookup failed:",profileError?.message);
      return json(req,403,{error:"پروفایل کاربر برای بررسی دسترسی رسانه پیدا نشد."});
    }
    const {data:adminRecord,error:adminError}=await server.from("admin_users")
      .select("user_id,role").eq("user_id",callerData.user.id).maybeSingle();
    if (adminError) return json(req,500,{error:"بررسی مجوز آپلود انجام نشد."});

    const isAdmin=!!adminRecord;
    const canManageAds=["owner","admin","ads_manager"].includes(String(adminRecord?.role ?? ""));
    const isPremium=!!profile.premium_tick &&
      (!profile.premium_expires_at || new Date(profile.premium_expires_at).getTime()>Date.now());
    const originalAllowed=isAdmin || isPremium;
    const maxBytes=originalAllowed ? PREMIUM_MEDIA_BYTES : FREE_IMAGE_BYTES;

    const form=await req.formData();
    const file=form.get("file");
    const folder=String(form.get("folder") ?? "");
    if (!(file instanceof File) || !file.size) return json(req,400,{error:"فایل معتبری دریافت نشد."});
    if (!ALLOWED_FOLDERS.has(folder)) return json(req,400,{error:"محل ذخیره‌سازی فایل معتبر نیست."});
    if (folder==="ads" && !canManageAds) return json(req,403,{error:"آپلود تصویر تبلیغ فقط برای مالک، مدیر و مدیر تبلیغات مجاز است."});
    if (folder==="ads" && !file.type.toLowerCase().startsWith("image/")) return json(req,415,{error:"برای کمپین تبلیغاتی فقط تصویر می‌توانی آپلود کنی."});
    if (file.size>maxBytes) return json(req,413,{error:originalAllowed?"حجم فایل از سقف ۲۵ مگابایتی مخزن رسانه بیشتر است.":"حجم تصویر حساب عادی نباید بیشتر از ۱۵ مگابایت باشد."});

    const type=file.type.toLowerCase();
    if (!ALLOWED_TYPES.has(type)) return json(req,415,{error:"نوع فایل پشتیبانی نمی‌شود."});
    if (type.startsWith("video/") && !originalAllowed) return json(req,403,{error:"انتشار ویدئو فقط برای پرمیوم فعال است."});
    if (!originalAllowed && type!=="image/webp") return json(req,415,{error:"حساب عادی فقط تصویر بهینه‌شدهٔ WebP می‌تواند ارسال کند."});

    const bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());
    if (!matchesSignature(type,bytes)) return json(req,415,{error:"امضای باینری فایل با نوع اعلام‌شده مطابقت ندارد."});

    const path=`${callerData.user.id}/${folder}/${crypto.randomUUID()}.${extensionFor(type)}`;
    const {error:uploadError}=await server.storage.from("owj-media").upload(path,file,{
      contentType:type,cacheControl:"3600",upsert:false
    });
    if (uploadError) {
      console.error("Secure media Storage upload failed:",uploadError.message);
      return json(req,502,{error:"ذخیره‌سازی رسانه انجام نشد؛ دوباره تلاش کن."});
    }
    return json(req,201,{path,type:type.startsWith("video/")?"video":"image",size:file.size,preservedOriginal:originalAllowed});
  } catch (error) {
    console.error("Secure media upload error:",error);
    return json(req,500,{error:"در پردازش آپلود رسانه خطای غیرمنتظره رخ داد."});
  }
});
