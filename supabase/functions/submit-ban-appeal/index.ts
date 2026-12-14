import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("OWJ_ALLOWED_ORIGIN") ?? Deno.env.get("HAVA_ALLOWED_ORIGIN") ?? "https://sadra915.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json(405,{error:"Method not allowed"});
  try{
    const url=Deno.env.get("SUPABASE_URL");
    const secret=Deno.env.get("SUPABASE_SECRET_KEYS")?JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if(!url||!secret)return json(500,{error:"Server is not configured"});
    const body=await req.json();
    const email=String(body.email??"").trim().toLowerCase();
    const reason=String(body.reason??"").trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||reason.length<10||reason.length>1500)return json(400,{error:"ایمیل یا متن اعتراض معتبر نیست."});
    const admin=createClient(url,secret,{auth:{autoRefreshToken:false,persistSession:false}});
    let matched=null;
    for(let page=1;page<=100;page++){
      const {data,error}=await admin.auth.admin.listUsers({page,perPage:100});
      if(error)throw error;
      matched=(data.users??[]).find(user=>String(user.email??"").toLowerCase()===email)??null;
      if(matched||(data.users??[]).length<100)break;
    }
    if(!matched)return json(200,{success:true,message:"اگر این ایمیل به یک حساب محدودشده تعلق داشته باشد، اعتراض ثبت خواهد شد."});
    const {data:restriction,error:restrictionError}=await admin.from("user_restrictions").select("id,expires_at").eq("user_id",matched.id).eq("scope","account").is("revoked_at",null).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(restrictionError)throw restrictionError;
    const banned=!!matched.banned_until&&new Date(matched.banned_until).getTime()>Date.now();
    const activeRestriction=!!restriction&&(!restriction.expires_at||new Date(restriction.expires_at).getTime()>Date.now());
    if(!banned&&!activeRestriction)return json(200,{success:true,message:"اگر این ایمیل به یک حساب محدودشده تعلق داشته باشد، اعتراض ثبت خواهد شد."});
    const {data:existing,error:existingError}=await admin.from("user_appeals").select("id").eq("user_id",matched.id).in("status",["pending","in_review"]).limit(1).maybeSingle();
    if(existingError)throw existingError;
    if(existing)return json(200,{success:true,message:"برای این حساب یک اعتراض در انتظار بررسی وجود دارد."});
    const {error:insertError}=await admin.from("user_appeals").insert({user_id:matched.id,restriction_id:restriction?.id??null,reason,status:"pending"});
    if(insertError)throw insertError;
    return json(200,{success:true,message:"اعتراض ثبت شد و برای بررسی به مدیریت اوج ارسال شد."});
  }catch(error){console.error("submit-ban-appeal failure",error);return json(400,{error:"ثبت اعتراض انجام نشد. کمی بعد دوباره تلاش کن."});}
});