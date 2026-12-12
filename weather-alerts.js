import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const config = window.OWJ_CONFIG ?? {};
const root = document.querySelector("#weatherAlertsList");
const labels = {info:"اطلاعیه",watch:"پایش",warning:"هشدار",emergency:"اضطراری"};
const typeLabels = {rain:"بارش",snow:"برف",dust:"گردوغبار",wind:"باد",heat:"گرما",cold:"سرما",storm:"طوفان",flood:"سیلاب",road:"جاده",general:"عمومی"};
const dateLabel = value => new Date(value).toLocaleString("fa-IR",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Tehran"});

async function loadWeatherAlerts(){
  if(!root) return;
  if(!config.supabaseUrl || !config.publishableKey){
    root.textContent="اطلاعیه‌ها در حال حاضر در دسترس نیستند.";
    return;
  }
  const client=createClient(config.supabaseUrl,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const now=new Date().toISOString();
  const {data,error}=await client.from("weather_alerts")
    .select("id,title,body,alert_type,severity,neighborhood,starts_at,ends_at,source_label")
    .eq("city","بیرجند").eq("status","published").lte("starts_at",now)
    .order("starts_at",{ascending:false}).limit(12);
  if(error){
    root.textContent="دریافت هشدارهای هواشناسی ناموفق بود.";
    return;
  }
  const active=(data??[]).filter(item=>!item.ends_at||new Date(item.ends_at).getTime()>Date.now()).sort((a,b)=>({emergency:0,warning:1,watch:2,info:3}[a.severity]??4)-({emergency:0,warning:1,watch:2,info:3}[b.severity]??4));
  root.replaceChildren();
  if(!active.length){
    const empty=document.createElement("div");
    empty.className="weather-alert-empty";
    empty.textContent="در حال حاضر هشدار فعالی برای بیرجند ثبت نشده است.";
    root.append(empty);
    return;
  }
  for(const item of active){
    const card=document.createElement("article");
    card.className="weather-alert-card severity-"+item.severity;
    const meta=document.createElement("div");meta.className="alert-meta";
    const severity=document.createElement("span");severity.className="alert-severity";severity.textContent=labels[item.severity]||"اطلاعیه";
    const type=document.createElement("small");type.textContent=typeLabels[item.alert_type]||item.alert_type;
    meta.append(severity,type);
    const title=document.createElement("h3");title.textContent=item.title;
    const body=document.createElement("p");body.textContent=item.body;
    const footer=document.createElement("small");
    footer.textContent=[item.neighborhood||"بیرجند",dateLabel(item.starts_at),item.source_label||"اوج"].join(" · ");
    card.append(meta,title,body,footer);root.append(card);
  }
}
loadWeatherAlerts();
