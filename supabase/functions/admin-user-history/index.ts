import { createClient } from "@supabase/supabase-js";
const corsHeaders={
  "Access-Control-Allow-Origin":Deno.env.get("OWJ_ALLOWED_ORIGIN")??Deno.env.get("HAVA_ALLOWED_ORIGIN")??"https://sadra915.github.io",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin",
};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json(405,{error:"Method not allowed"});
  try{
    const authorization=req.headers.get("Authorization")??"";
    if(!authorization.startsWith("Bearer "))return json(401,{error:"ورود مدیر لازم است."});
    const url=Deno.env.get("SUPABASE_URL");
    const secretRaw=Deno.env.get("SUPABASE_SECRET_KEYS")??Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
    let secretKey=secretRaw;try{secretKey=JSON.parse(secretRaw).default??secretRaw;}catch{/* legacy key */}
    const publishableRaw=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??Deno.env.get("SUPABASE_ANON_KEY")??"";
    let publishableKey=publishableRaw;try{publishableKey=JSON.parse(publishableRaw).default??publishableRaw;}catch{/* legacy key */}
    if(!url||!secretKey||!publishableKey)return json(500,{error:"Server is not configured"});
    const callerClient=createClient(url,publishableKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:callerData,error:authError}=await callerClient.auth.getUser();
    if(authError||!callerData.user)return json(401,{error:"نشست مدیر معتبر نیست."});
    const admin=createClient(url,secretKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:callerRole,error:roleError}=await admin.from("admin_users").select("role").eq("user_id",callerData.user.id).maybeSingle();
    if(roleError||!callerRole?.role||!["owner","admin"].includes(callerRole.role))return json(403,{error:"فقط مدیر و مالک به تاریخچهٔ کامل دسترسی دارند."});
    const body=await req.json();
    const targetUserId=String(body.target_user_id??"");
    if(!uuid(targetUserId))return json(400,{error:"شناسهٔ کاربر معتبر نیست."});
    const {data:targetStaff,error:targetStaffError}=await admin.from("admin_users").select("role").eq("user_id",targetUserId).maybeSingle();
    if(targetStaffError)throw targetStaffError;
    if((targetStaff?.role==="owner"&&callerRole.role!=="owner")||(targetStaff?.role==="admin"&&callerRole.role!=="owner"))return json(403,{error:"برای مشاهدهٔ تاریخچهٔ این عضو تیم، سطح مالک لازم است."});
    const [profile,weekly,scoreEvents,actions,restrictions,appeals]=await Promise.all([
      admin.from("profiles").select("id,username,display_name,reputation,blue_tick,premium_tick,active_user,premium_expires_at").eq("id",targetUserId).maybeSingle(),
      admin.from("league_weekly_scores").select("week_start,points,contribution_count,updated_at").eq("user_id",targetUserId).order("week_start",{ascending:false}).limit(12),
      admin.from("league_score_events").select("id,week_start,event_type,points,created_at").eq("user_id",targetUserId).order("created_at",{ascending:false}).limit(50),
      admin.from("moderation_actions").select("id,actor_id,action,reason,expires_at,metadata,created_at").eq("target_user_id",targetUserId).order("created_at",{ascending:false}).limit(60),
      admin.from("user_restrictions").select("id,scope,reason,created_by,expires_at,created_at,revoked_at,revoke_reason").eq("user_id",targetUserId).order("created_at",{ascending:false}).limit(40),
      admin.from("user_appeals").select("id,reason,status,review_note,reviewed_by,created_at,reviewed_at").eq("user_id",targetUserId).order("created_at",{ascending:false}).limit(30),
    ]);
    for(const item of [profile,weekly,scoreEvents,actions,restrictions,appeals])if(item.error)throw item.error;
    if(!profile.data)return json(404,{error:"پروفایل کاربر پیدا نشد."});
    return json(200,{profile:profile.data,weekly_scores:weekly.data??[],score_events:scoreEvents.data??[],moderation_actions:actions.data??[],restrictions:restrictions.data??[],appeals:appeals.data??[]});
  }catch(error){
    const e=error as {message?:string;code?:string};
    console.error("admin-user-history error",{code:e?.code,message:e?.message});
    return json(500,{error:"دریافت تاریخچهٔ مدیریتی انجام نشد."});
  }
});