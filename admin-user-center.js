import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const cfg = window.OWJ_CONFIG ?? {};
const $ = (s, root=document) => root.querySelector(s);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let client = null, role = null, currentPage = 1;
const date = value => value ? new Date(value).toLocaleString("fa-IR") : "—";
function toast(message, error=false) {
  let node=$("#adminUserCenterToast");
  if(!node){node=document.createElement("div");node.id="adminUserCenterToast";node.style.cssText="position:fixed;bottom:20px;right:20px;z-index:10001;padding:12px 16px;border-radius:12px;background:#25485d;color:white;box-shadow:0 12px 34px #102b3c33;font:12px Vazirmatn;max-width:90vw";document.body.append(node);}
  node.style.background=error?"#a84f58":"#25485d";node.textContent=message;setTimeout(()=>node.remove(),3600);
}
function modal(title, html) {
  let node=$("#adminCenterModal");
  if(!node){node=document.createElement("div");node.id="adminCenterModal";node.style.cssText="position:fixed;inset:0;z-index:10000;background:#102c3dcc;backdrop-filter:blur(8px);display:grid;place-items:center;padding:14px";node.innerHTML='<section style="background:var(--panel,#fff);color:inherit;border-radius:20px;padding:20px;width:min(560px,100%);max-height:88vh;overflow:auto"><button id="adminCenterClose" class="back" style="float:left">بستن ✕</button><h2 id="adminCenterTitle" style="font:700 17px Vazirmatn;margin:8px 0 16px"></h2><div id="adminCenterBody"></div></section>';document.body.append(node);$("#adminCenterClose",node).onclick=()=>node.remove();node.onclick=e=>{if(e.target===node)node.remove();};}
  $("#adminCenterTitle",node).textContent=title;$("#adminCenterBody",node).innerHTML=html;
}
async function callAction(body) {
  const {data,error}=await client.functions.invoke("admin-user-action",{body});
  if(error||!data?.success){let detail=data?.detail||error?.message||"عملیات ناموفق بود.";if(error?.context instanceof Response){try{detail=(await error.context.clone().json()).detail||detail;}catch{}}throw new Error(data?.error?data.error+" · "+detail:detail);}
  return data;
}
function injectPanels(){
  if(!$("#adminDirectoryPanel")){
    const panel=document.createElement("section");panel.id="adminDirectoryPanel";panel.className="section panel";
    panel.innerHTML='<div class="section-title"><div><h2>مدیریت همه حساب‌ها</h2><small>فهرست کامل حساب‌های ثبت‌شده · فقط مدیر و مالک</small></div><button class="back" id="directoryRefresh">↻ بازخوانی</button></div><div id="directoryList"><p class="footnote">در حال دریافت فهرست…</p></div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px"><button class="back" id="directoryPrev">قبلی</button><small id="directoryPageLabel" class="footnote">صفحه ۱</small><button class="back" id="directoryNext">بعدی</button></div>';
    ($("#adminUserPanel")||$("#users"))?.insertAdjacentElement("afterend",panel);
    $("#directoryRefresh").onclick=()=>loadDirectory(currentPage);
    $("#directoryPrev").onclick=()=>loadDirectory(Math.max(1,currentPage-1));
    $("#directoryNext").onclick=()=>loadDirectory(currentPage+1);
  }
  if(!$("#adminAppealsPanel")){
    const panel=document.createElement("section");panel.id="adminAppealsPanel";panel.className="section panel";
    panel.innerHTML='<div class="section-title"><div><h2>اعتراض‌های کاربران</h2><small>درخواست بازبینی محدودیت‌ها و بن حساب</small></div><button class="back" id="appealsRefresh">↻ بازخوانی</button></div><div id="appealsList"><p class="footnote">در حال دریافت…</p></div>';
    $("#adminDirectoryPanel")?.insertAdjacentElement("afterend",panel);$("#appealsRefresh").onclick=loadAppeals;
  }
  if(!$("#adminReportsDetailPanel")){
    const panel=document.createElement("section");panel.id="adminReportsDetailPanel";panel.className="section panel";
    panel.innerHTML='<div class="section-title"><div><h2>مرکز بررسی گزارش‌ها</h2><small>گزارش‌دهنده، فرد گزارش‌شده و محتوای اصلی</small></div><button class="back" id="reportsRefresh">↻ بازخوانی</button></div><div id="reportsDetailList"><p class="footnote">در حال دریافت گزارش‌ها…</p></div>';
    $("#queue")?.closest(".panel")?.insertAdjacentElement("afterend",panel);$("#reportsRefresh").onclick=loadDetailedReports;
  }
}
async function loadDirectory(page=1){
  if(!["owner","admin"].includes(role))return;
  const host=$("#directoryList");if(!host)return;host.innerHTML='<p class="footnote">در حال دریافت فهرست حساب‌ها…</p>';
  const {data,error}=await client.functions.invoke("admin-user-directory",{body:{page}});
  if(error||!data?.users){host.innerHTML='<p class="footnote">فهرست دریافت نشد. تابع امن admin-user-directory باید روی Supabase فعال باشد.</p>';return;}
  currentPage=data.page;$("#directoryPageLabel").textContent="صفحه "+currentPage.toLocaleString("fa-IR");
  $("#directoryPrev").disabled=currentPage<=1;$("#directoryNext").disabled=!data.has_more;
  if(!data.users.length){host.innerHTML='<p class="footnote">در این صفحه حسابی وجود ندارد.</p>';return;}
  host.innerHTML='<div class="table-wrap"><table><thead><tr><th>حساب</th><th>ایمیل</th><th>وضعیت</th><th>آخرین ورود</th><th>مدیریت</th></tr></thead><tbody>'+data.users.map(u=>{
    const isBanned=!!u.banned_until&&new Date(u.banned_until)>new Date();
    const activeBan=(u.restrictions||[]).some(x=>x.scope==="account");
    const status=isBanned||activeBan?'<span style="color:#c66d68">محدود / بن</span>':'<span class="status">فعال</span>';
    return '<tr><td><b>'+esc(u.display_name)+'</b><small style="display:block;color:#93a5af">@'+esc(u.username||"—")+(u.staff_role?" · "+esc(u.staff_role):"")+'</small></td><td>'+esc(u.email||"—")+'</td><td>'+status+'</td><td>'+esc(date(u.last_sign_in_at))+'</td><td><button class="back" data-account="'+esc(u.id)+'">جزئیات / بن</button></td></tr>';
  }).join("")+'</tbody></table></div>';
  host.querySelectorAll("[data-account]").forEach(btn=>btn.onclick=()=>openAccount(data.users.find(u=>u.id===btn.dataset.account)));
}
function openAccount(user){
  const restrictions=(user.restrictions||[]).map(r=>'<div style="padding:10px;border:1px solid #e8eef1;border-radius:12px;margin:7px 0"><b>'+esc(({account:"بن حساب",post:"محدودیت انتشار",comment:"محدودیت دیدگاه",chat:"محدودیت چت",social:"محدودیت تعامل"}[r.scope]||r.scope))+'</b><p>'+esc(r.reason)+'</p><small>پایان: '+esc(date(r.expires_at))+'</small></div>').join("")||'<p class="footnote">محدودیت فعالی ثبت نشده است.</p>';
  modal("مدیریت حساب · "+(user.display_name||"کاربر"),'<div style="display:grid;gap:8px;font:12px Vazirmatn"><p><b>ایمیل:</b> '+esc(user.email||"—")+'</p><p><b>نام کاربری:</b> @'+esc(user.username||"—")+'</p><p><b>تاریخ ثبت‌نام:</b> '+esc(date(user.created_at))+'</p><p><b>آخرین ورود:</b> '+esc(date(user.last_sign_in_at))+'</p><p><b>وضعیت Auth:</b> '+esc(user.banned_until?date(user.banned_until):"بدون مسدودی Auth")+'</p><hr><b>محدودیت‌ها</b>'+restrictions+'<button id="accountBanBtn" class="reject" style="padding:11px;border:0;border-radius:10px">⛔ بن / مسدودسازی حساب</button><button id="accountRestoreBtn" class="approve" style="padding:11px;border:0;border-radius:10px">✓ رفع بن و محدودیت‌ها</button></div>');
  $("#accountBanBtn").onclick=()=>banForm(user);
  $("#accountRestoreBtn").onclick=async()=>{const reason=prompt("دلیل رفع بن (حداقل ۵ نویسه):");if(!reason||reason.trim().length<5)return;try{await callAction({target_user_id:user.id,target_type:"user",action:"restore",reason:reason.trim()});$("#adminCenterModal")?.remove();toast("بن و محدودیت‌ها رفع شد.");await loadDirectory(currentPage);}catch(e){toast(e.message,true);}};
}
function banForm(user){
  modal("اعمال بن برای "+(user.display_name||"کاربر"),'<form id="banAccountForm" style="display:grid;gap:11px;font:12px Vazirmatn"><label>نوع بن<select name="duration" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"><option value="permanent">دائم</option><option value="1">۱ ساعت</option><option value="24">۱ روز</option><option value="72">۳ روز</option><option value="168">۷ روز</option><option value="720">۳۰ روز</option><option value="2160">۹۰ روز</option><option value="8760">۳۶۵ روز</option></select></label><label>دلیل دقیق بن<textarea name="reason" required minlength="5" maxlength="1000" rows="4" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></textarea></label><small class="footnote">حساب پس از ثبت از ورود جدید منع می‌شود. بن دائمی در Auth با دوره بسیار طولانی اعمال می‌شود و تا زمان رفع دستی ادامه دارد.</small><button class="modal-submit">تأیید بن حساب</button></form>');
  $("#banAccountForm").onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget));const reason=String(f.reason).trim();if(reason.length<5)return;const hours=f.duration==="permanent"?0:Number(f.duration);try{await callAction({target_user_id:user.id,target_type:"user",action:"ban",duration_hours:hours,reason});$("#adminCenterModal")?.remove();toast("بن حساب ثبت شد.");await loadDirectory(currentPage);}catch(err){toast(err.message,true);}};
}
async function loadAppeals(){
  if(!["owner","admin","moderator"].includes(role))return;
  const host=$("#appealsList");if(!host)return;
  const {data,error}=await client.from("user_appeals").select("id,user_id,restriction_id,report_id,reason,status,created_at").in("status",["pending","in_review"]).order("created_at",{ascending:false}).limit(50);
  if(error){host.innerHTML='<p class="footnote">اعتراض‌ها بارگذاری نشدند: '+esc(error.message)+'</p>';return;}
  if(!data?.length){host.innerHTML='<p class="footnote">اعتراض در انتظار بررسی وجود ندارد.</p>';return;}
  const ids=[...new Set(data.map(x=>x.user_id))];const {data:profiles}=await client.from("profiles").select("id,display_name,username").in("id",ids);const map=new Map((profiles||[]).map(p=>[p.id,p]));
  host.innerHTML=data.map(a=>{const p=map.get(a.user_id)||{};return '<article class="queue-item"><div class="thumb text">⚖</div><div class="queue-info"><b>'+esc(p.display_name||"کاربر")+' · @'+esc(p.username||"—")+'</b><p>'+esc(a.reason)+'</p><small>'+esc(date(a.created_at))+' · '+esc(a.status)+'</small></div><div class="actions"><button class="approve" data-appeal-accept="'+esc(a.id)+'">پذیرش</button><button class="reject" data-appeal-reject="'+esc(a.id)+'">رد</button></div></article>';}).join("");
  host.querySelectorAll("[data-appeal-accept]").forEach(b=>b.onclick=()=>reviewAppeal(b.dataset.appealAccept,"accepted"));
  host.querySelectorAll("[data-appeal-reject]").forEach(b=>b.onclick=()=>reviewAppeal(b.dataset.appealReject,"rejected"));
}
async function reviewAppeal(id,status){
  if(!["owner","admin","moderator"].includes(role))return;
  const note=prompt("یادداشت بررسی (حداقل ۵ نویسه):");if(!note||note.trim().length<5)return;
  try{await callAction({target_user_id:null,target_type:"user",action:"resolve_appeal",appeal_id:id,appeal_status:status,reason:note.trim()});toast(status==="accepted"?"اعتراض پذیرفته شد و بن حساب رفع شد.":"اعتراض رد شد.");await loadAppeals();await loadDirectory(currentPage);}catch(e){toast(e.message,true);}
}
const contentTable={post:"posts",comment:"comments",story:"stories",chat_message:"chat_messages",direct_message:"direct_messages",advertisement:"ad_campaigns",weather_observation:"weather_observations"};
async function loadDetailedReports(){
  if(!["owner","admin","moderator"].includes(role))return;
  const host=$("#reportsDetailList");if(!host)return;
  const {data,error}=await client.from("content_reports").select("id,tracking_code,reporter_id,target_type,target_id,reported_user_id,reason,details,status,created_at").in("status",["new","in_review"]).order("created_at",{ascending:false}).limit(40);
  if(error){host.innerHTML='<p class="footnote">گزارش‌ها دریافت نشدند: '+esc(error.message)+'</p>';return;}
  if(!data?.length){host.innerHTML='<p class="footnote">گزارش باز وجود ندارد.</p>';return;}
  const userIds=[...new Set(data.flatMap(r=>[r.reporter_id,r.reported_user_id].filter(Boolean)))];
  const {data:profiles}=await client.from("profiles").select("id,display_name,username").in("id",userIds);
  const users=new Map((profiles||[]).map(p=>[p.id,p]));
  const content=new Map();
  await Promise.all(Object.entries(contentTable).map(async([type,table])=>{
    const ids=[...new Set(data.filter(r=>r.target_type===type).map(r=>r.target_id).filter(Boolean))];if(!ids.length)return;
    let query=client.from(table).select("*").in("id",ids);
    const result=await query;
    if(!result.error)for(const item of result.data||[])content.set(type+":"+item.id,item);
  }));
  host.innerHTML=data.map(r=>{
    const reporter=users.get(r.reporter_id)||{},reported=users.get(r.reported_user_id)||{};
    const item=content.get(r.target_type+":"+r.target_id);
    const original=item?(item.body||item.caption||item.title||item.description||item.content||"محتوای متنی ثبت نشده است."):"محتوای اصلی دریافت نشد یا حذف شده است.";
    const media=item?.media_path||item?.creative_path||"";
    return '<article class="panel" style="margin:10px 0;padding:14px;border-radius:14px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>⚑ '+esc(r.reason)+' · '+esc(r.target_type)+'</b><small>'+esc(date(r.created_at))+' · '+esc(r.tracking_code)+'</small></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin:10px 0"><div class="security-note"><b>گزارش‌دهنده</b><br>'+esc(reporter.display_name||"حساب ناشناس")+' · @'+esc(reporter.username||"—")+'</div><div class="security-note"><b>گزارش‌شده</b><br>'+esc(reported.display_name||"نامشخص")+' · @'+esc(reported.username||"—")+'</div></div><div style="background:var(--surface,#f4f8fa);padding:12px;border-radius:12px"><b>محتوای گزارش‌شده</b><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(original)+'</p>'+(media?'<small>رسانه: '+esc(media)+'</small>':"")+'</div><p>'+esc(r.details||"بدون توضیح تکمیلی")+'</p><div class="actions"><button class="approve" data-report-hide="'+esc(r.id)+'" data-type="'+esc(r.target_type)+'" data-id="'+esc(r.target_id)+'">مخفی‌سازی</button><button class="report" data-report-close="'+esc(r.id)+'">بستن گزارش</button></div></article>';
  }).join("");
  host.querySelectorAll("[data-report-hide]").forEach(b=>b.onclick=async()=>{const reason=prompt("دلیل مخفی‌سازی (حداقل ۵ نویسه):");if(!reason||reason.trim().length<5)return;try{await callAction({target_user_id:null,target_type:b.dataset.type,target_id:b.dataset.id,action:"hide_content",reason:reason.trim()});await callAction({target_user_id:null,target_type:"user",action:"resolve_report",report_id:b.dataset.reportHide,report_status:"resolved",reason:reason.trim()});toast("محتوا مخفی و گزارش رسیدگی شد.");await loadDetailedReports();}catch(e){toast(e.message,true);}});
  host.querySelectorAll("[data-report-close]").forEach(b=>b.onclick=async()=>{const reason=prompt("دلیل بستن گزارش:");if(!reason||reason.trim().length<5)return;try{await callAction({target_user_id:null,target_type:"user",action:"resolve_report",report_id:b.dataset.reportClose,report_status:"dismissed",reason:reason.trim()});toast("گزارش بسته شد.");await loadDetailedReports();}catch(e){toast(e.message,true);}});
}
async function init(){
  if(!cfg.supabaseUrl||!cfg.publishableKey)return;
  client=createClient(cfg.supabaseUrl,cfg.publishableKey,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:true}});
  const {data}=await client.auth.getSession();if(!data.session)return;
  const {data:staff,error}=await client.from("admin_users").select("role").eq("user_id",data.session.user.id).maybeSingle();
  if(error||!staff)return;role=staff.role;injectPanels();
  if(["owner","admin"].includes(role))await loadDirectory(1);
  if(["owner","admin","moderator"].includes(role))await Promise.all([loadAppeals(),loadDetailedReports()]);
  client.auth.onAuthStateChange((_event,session)=>{if(!session){role=null;$("#adminDirectoryPanel")?.remove();$("#adminAppealsPanel")?.remove();$("#adminReportsDetailPanel")?.remove();}});
}
init().catch(error=>{console.error("Admin user center:",error);toast("مرکز مدیریت کاربران بارگذاری نشد.",true);});