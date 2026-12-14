import { createClient } from "@supabase/supabase-js";
const corsHeaders={
  "Access-Control-Allow-Origin":Deno.env.get("OWJ_ALLOWED_ORIGIN")??Deno.env.get("HAVA_ALLOWED_ORIGIN")??"https://sadra915.github.io",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin",
};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json(405,{error:"Method not allowed"});
  try{
    const authorization=req.headers.get("Authorization");if(!authorization?.startsWith("Bearer "))return json(401,{error:"ورود مدیر لازم است."});
    const url=Deno.env.get("SUPABASE_URL");
    const secret=Deno.env.get("SUPABASE_SECRET_KEYS")?JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publishable=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")?JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default:Deno.env.get("SUPABASE_ANON_KEY");
    if(!url||!secret||!publishable)return json(500,{error:"Server is not configured"});
    const callerClient=createClient(url,publishable,{global:{headers:{Authorization:authorization}},auth:{autoRefreshToken:false,persistSession:false}});
    const {data:caller,error:authError}=await callerClient.auth.getUser();if(authError||!caller.user)return json(401,{error:"نشست مدیر معتبر نیست."});
    const admin=createClient(url,secret,{auth:{autoRefreshToken:false,persistSession:false}});
    const {data:staff,error:staffError}=await admin.from("admin_users").select("role").eq("user_id",caller.user.id).maybeSingle();
    if(staffError||!staff||!["owner","admin","moderator"].includes(staff.role))return json(403,{error:"دسترسی بررسی اعتراض‌ها ندارید."});
    const {data:appeals,error:appealError}=await admin.from("user_appeals").select("id,user_id,restriction_id,report_id,reason,status,created_at").in("status",["pending","in_review"]).order("created_at",{ascending:false}).limit(50);
    if(appealError)throw appealError;
    const ids=[...new Set((appeals??[]).map((a:any)=>a.user_id))];
    const {data:profiles,error:profileError}=ids.length?await admin.from("profiles").select("id,display_name,username").in("id",ids):{data:[],error:null};
    if(profileError)throw profileError;
    const users=new Map((profiles??[]).map((p:any)=>[p.id,p]));
    const result=(appeals??[]).map((a:any)=>({...a,user:users.get(a.user_id)??null}));
    return json(200,{appeals:result});
  }catch(error){console.error("admin-appeal-details failure",error);return json(400,{error:"اعتراض‌ها دریافت نشدند."});}
});