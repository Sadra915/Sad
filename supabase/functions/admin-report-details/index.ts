import { createClient } from "@supabase/supabase-js";
const corsHeaders={
  "Access-Control-Allow-Origin":Deno.env.get("OWJ_ALLOWED_ORIGIN")??Deno.env.get("HAVA_ALLOWED_ORIGIN")??"https://sadra915.github.io",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin",
};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
const contentSources:Record<string,{table:string,columns:string}>={
  post:{table:"posts",columns:"id,author_id,title,body,kind,media_path,media_type,city,created_at"},
  comment:{table:"comments",columns:"id,author_id,post_id,body,created_at"},
  story:{table:"stories",columns:"id,author_id,caption,media_path,media_type,created_at"},
  chat_message:{table:"chat_messages",columns:"id,author_id,body,media_path,media_type,created_at"},
  direct_message:{table:"direct_messages",columns:"id,sender_id,body,media_path,media_type,created_at"},
  advertisement:{table:"ad_campaigns",columns:"id,title,body,creative_path,created_at"},
  weather_observation:{table:"weather_observations",columns:"id,reporter_id,observation_type,description,city,neighborhood,observed_at,temperature_c,wind_speed_kmh,precipitation_mm,media_path,created_at"},
  profile:{table:"profiles",columns:"id,username,display_name,bio,avatar_path,profile_cover_path,created_at"},
  user:{table:"profiles",columns:"id,username,display_name,bio,avatar_path,profile_cover_path,created_at"},
};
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
    if(staffError||!staff||!["owner","admin","moderator"].includes(staff.role))return json(403,{error:"دسترسی بررسی گزارش‌ها ندارید."});
    const {data:reports,error:reportError}=await admin.from("content_reports").select("id,tracking_code,reporter_id,target_type,target_id,reported_user_id,reason,details,status,created_at").in("status",["new","in_review"]).order("created_at",{ascending:false}).limit(40);
    if(reportError)throw reportError;
    const ids=[...new Set((reports??[]).flatMap((r:any)=>[r.reporter_id,r.reported_user_id].filter(Boolean)))];
    const {data:profiles,error:profileError}=ids.length?await admin.from("profiles").select("id,display_name,username").in("id",ids):{data:[],error:null};
    if(profileError)throw profileError;
    const users=new Map((profiles??[]).map((p:any)=>[p.id,p]));
    const content=new Map<string,any>();
    await Promise.all(Object.entries(contentSources).map(async([type,source])=>{
      const targetIds=[...new Set((reports??[]).filter((r:any)=>r.target_type===type).map((r:any)=>r.target_id).filter(Boolean))];
      if(!targetIds.length)return;
      const {data,error}=await (admin as any).from(source.table).select(source.columns).in("id",targetIds);
      if(error){console.warn("report target unavailable",type,error.message);return;}
      for(const row of data??[])content.set(type+":"+row.id,row);
    }));
    const result=(reports??[]).map((report:any)=>{
      const target=content.get(report.target_type+":"+report.target_id)??null;
      const contentOwnerId=target?.author_id??target?.sender_id??target?.reporter_id??((report.target_type==="profile"||report.target_type==="user")?target?.id:null);
      return {...report,reporter:users.get(report.reporter_id)??null,reported_user:users.get(report.reported_user_id??contentOwnerId)??null,reported_content:target};
    });
    return json(200,{reports:result});
  }catch(error){console.error("admin-report-details failure",error);return json(400,{error:"جزئیات گزارش‌ها دریافت نشد."});}
});