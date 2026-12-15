import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const cfg = window.OWJ_CONFIG ?? {};
const $ = (s, root=document) => root.querySelector(s);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let client = null, role = null, currentPage = 1, initializedUserId = null, pendingUserId = null, toastTimer = null;
const date = value => value ? new Date(value).toLocaleString("fa-IR") : "—";
function toast(message, error=false) {
  let node=$("#adminUserCenterToast");
  if(!node){node=document.createElement("div");node.id="adminUserCenterToast";node.style.cssText="position:fixed;bottom:20px;right:20px;z-index:10001;padding:12px 16px;border-radius:12px;background:#25485d;color:white;box-shadow:0 12px 34px #102b3c33;font:12px Vazirmatn;max-width:90vw";document.body.append(node);}
  node.style.background=error?"#a84f58":"#25485d";node.setAttribute("role",error?"alert":"status");node.setAttribute("aria-live","polite");node.textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.remove(),6500);
}
function modal(title, html) {
  let node=$("#adminCenterModal");
  if(!node){node=document.createElement("div");node.id="adminCenterModal";node.style.cssText="position:fixed;inset:0;z-index:10000;background:#102c3dcc;backdrop-filter:blur(8px);display:grid;place-items:center;padding:14px";node.innerHTML='<section style="background:var(--panel,#fff);color:inherit;border-radius:20px;padding:20px;width:min(560px,100%);max-height:88vh;overflow:auto"><button id="adminCenterClose" class="back" style="float:left">بستن ✕</button><h2 id="adminCenterTitle" style="font:700 17px Vazirmatn;margin:8px 0 16px"></h2><div id="adminCenterBody"></div></section>';document.body.append(node);$("#adminCenterClose",node).onclick=()=>node.remove();node.onclick=e=>{if(e.target===node)node.remove();};}
  $("#adminCenterTitle",node).textContent=title;$("#adminCenterBody",node).innerHTML=html;
}
function askReason({title,description,label="دلیل اقدام",submitLabel="ثبت",initialValue=""}){
  return new Promise(resolve=>{
    modal(title,`<form id="adminCenterReasonForm" style="display:grid;gap:12px;font:12px Vazirmatn">
      ${description?`<p style="margin:0;color:var(--muted,#789);line-height:1.9">${esc(description)}</p>`:""}
      <label style="display:grid;gap:7px">${esc(label)}<textarea id="adminCenterReasonText" name="reason" minlength="5" maxlength="1000" required rows="4" style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #dce7ec;border-radius:12px;font:12px Vazirmatn;resize:vertical">${esc(initialValue)}</textarea></label>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="back" id="adminCenterReasonCancel">انصراف</button><button type="submit" class="modal-submit" id="adminCenterReasonSubmit" disabled>${esc(submitLabel)}</button></div>
    </form>`);
    const overlay=$("#adminCenterModal"),form=$("#adminCenterReasonForm"),textarea=$("#adminCenterReasonText"),submit=$("#adminCenterReasonSubmit");
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;overlay?.remove();resolve(value);};
    const update=()=>{submit.disabled=textarea.value.trim().length<5;};
    textarea.addEventListener("input",update);
    form.addEventListener("submit",event=>{event.preventDefault();const value=textarea.value.trim();if(value.length<5){toast("دلیل باید حداقل ۵ نویسه باشد.",true);return;}finish(value);});
    $("#adminCenterReasonCancel",overlay).onclick=()=>finish(null);
    $("#adminCenterClose",overlay).onclick=()=>finish(null);
    overlay.onclick=event=>{if(event.target===overlay)finish(null);};
    update();textarea.focus();
  });
}
async function callAction(body) {
  const {data,error}=await client.functions.invoke("admin-user-action",{body});
  if(error||!data?.success){let failure=data;if(error?.context instanceof Response){try{failure=await error.context.clone().json();}catch{}}const detail=[failure?.stage?"مرحله: "+failure.stage:"",failure?.code?"کد: "+failure.code:"",failure?.detail||error?.message||"عملیات ناموفق بود."].filter(Boolean).join(" · ");throw new Error((failure?.error||"عملیات مدیریتی انجام نشد.")+" · "+detail);}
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
  if(error||!data?.users){const detail=data?.error||error?.message||"پاسخ نامعتبر سرور";host.innerHTML='<p class="footnote" style="color:#b65d62">فهرست دریافت نشد: '+esc(detail)+'</p>';toast("دریافت فهرست کاربران ناموفق بود: "+detail,true);return []; }
  currentPage=data.page;$("#directoryPageLabel").textContent="صفحه "+currentPage.toLocaleString("fa-IR");
  $("#directoryPrev").disabled=currentPage<=1;$("#directoryNext").disabled=!data.has_more;
  if(!data.users.length){host.innerHTML='<p class="footnote">در این صفحه حسابی وجود ندارد.</p>';return []; }
  host.innerHTML='<div class="table-wrap"><table><thead><tr><th>حساب</th><th>ایمیل</th><th>وضعیت</th><th>آخرین ورود</th><th>مدیریت</th></tr></thead><tbody>'+data.users.map(u=>{
    const isBanned=!!u.banned_until&&new Date(u.banned_until)>new Date();
    const activeBan=(u.restrictions||[]).some(x=>x.scope==="account");
    const status=isBanned||activeBan?'<span style="color:#c66d68">محدود / بن</span>':'<span class="status">فعال</span>';
    return '<tr><td><b>'+esc(u.display_name)+'</b><small style="display:block;color:#93a5af">@'+esc(u.username||"—")+(u.staff_role?" · "+esc(u.staff_role):"")+'</small></td><td>'+esc(u.email||"—")+'</td><td>'+status+'</td><td>'+esc(date(u.last_sign_in_at))+'</td><td><button class="back" data-account="'+esc(u.id)+'">جزئیات / بن</button></td></tr>';
  }).join("")+'</tbody></table></div>';
  host.querySelectorAll("[data-account]").forEach(btn=>btn.onclick=()=>openAccount(data.users.find(u=>u.id===btn.dataset.account)));return data.users;
}
function openAccount(user){
  const restrictions=(user.restrictions||[]).map(r=>'<div style="padding:10px;border:1px solid #e8eef1;border-radius:12px;margin:7px 0"><b>'+esc(({account:"بن حساب",post:"محدودیت انتشار",comment:"محدودیت دیدگاه",chat:"محدودیت چت",social:"محدودیت تعامل"}[r.scope]||r.scope))+'</b><p>'+esc(r.reason)+'</p><small>پایان: '+esc(date(r.expires_at))+'</small></div>').join("")||'<p class="footnote">محدودیت فعالی ثبت نشده است.</p>';
  modal("مدیریت حساب · "+(user.display_name||"کاربر"),'<div style="display:grid;gap:8px;font:12px Vazirmatn"><p><b>ایمیل:</b> '+esc(user.email||"—")+'</p><p><b>نام کاربری:</b> @'+esc(user.username||"—")+'</p><p><b>تاریخ ثبت‌نام:</b> '+esc(date(user.created_at))+'</p><p><b>آخرین ورود:</b> '+esc(date(user.last_sign_in_at))+'</p><p><b>وضعیت Auth:</b> '+esc(user.banned_until?date(user.banned_until):"بدون مسدودی Auth")+'</p><hr><b>محدودیت‌ها</b>'+restrictions+'<div style="padding:10px;border-radius:12px;background:#f2f7f9;line-height:2"><b>امکانات حساب</b><br>تیک آبی: '+(user.blue_tick?"فعال":"ندارد")+' · پرمیوم: '+(user.premium_tick?"فعال":"ندارد")+' · کاربر فعال: '+(user.active_user?"فعال":"ندارد")+'</div><button id="accountPrivilegesBtn" class="back" style="padding:11px;border:0;border-radius:10px;background:#e8f3f7;color:#3d86a8">✦ مدیریت امکانات، نشان‌ها و هدیهٔ توکن</button><button id="accountScoreBtn" class="back" style="padding:11px;border:0;border-radius:10px">🏆 تنظیم امتیاز</button><button id="accountHistoryBtn" class="back" style="padding:11px;border:0;border-radius:10px">▤ تاریخچهٔ کامل اقدامات و امتیازها</button><button id="accountBanBtn" class="reject" style="padding:11px;border:0;border-radius:10px">⛔ بن / مسدودسازی حساب</button><button id="accountRestoreBtn" class="approve" style="padding:11px;border:0;border-radius:10px">✓ رفع بن و محدودیت‌ها</button></div>');
  $("#accountBanBtn").onclick=()=>banForm(user);
  $("#accountPrivilegesBtn").onclick=()=>privilegesForm(user);
  $("#accountScoreBtn").onclick=()=>scoreForm(user);
  $("#accountHistoryBtn").onclick=()=>showUserHistory(user);
  $("#accountRestoreBtn").onclick=async()=>{
    const button=$("#accountRestoreBtn");
    const reason=await askReason({title:"رفع بن و محدودیت‌ها",description:"این عملیات مسدودی ورود و تمام محدودیت‌های فعال این حساب را لغو می‌کند.",label:"دلیل رفع بن",submitLabel:"تأیید رفع بن"});
    if(!reason)return;
    button.disabled=true;button.textContent="در حال رفع محدودیت…";
    try{
      const result=await callAction({target_user_id:user.id,target_type:"user",action:"restore",reason});
      const refreshed=await loadDirectory(currentPage);const updated=refreshed?.find(item=>item.id===user.id);if(!updated)throw new Error("وضعیت تازهٔ حساب از سرور دریافت نشد؛ نتیجهٔ رفع بن قابل تأیید نیست.");
      const stillBanned=!!updated?.banned_until&&new Date(updated.banned_until)>new Date();
      const stillRestricted=(updated?.restrictions||[]).some(item=>!item.expires_at||new Date(item.expires_at)>new Date());
      if(stillBanned||stillRestricted)throw new Error("سرور عملیات را پذیرفت اما وضعیت حساب هنوز محدود است؛ دوباره بررسی کن.");
      toast(result.audit_warning?"محدودیت‌ها رفع شد؛ ثبت تاریخچه هشدار دارد.":"رفع بن و تمام محدودیت‌ها تأیید شد.");
      if(updated)openAccount(updated);else $("#adminCenterModal")?.remove();
    }catch(e){toast(e.message,true);openAccount(user);}
  };
}
function banForm(user){
  modal("اعمال بن برای "+(user.display_name||"کاربر"),'<form id="banAccountForm" style="display:grid;gap:11px;font:12px Vazirmatn"><label>نوع بن<select name="duration" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"><option value="permanent">دائم</option><option value="1">۱ ساعت</option><option value="24">۱ روز</option><option value="72">۳ روز</option><option value="168">۷ روز</option><option value="720">۳۰ روز</option><option value="2160">۹۰ روز</option><option value="8760">۳۶۵ روز</option></select></label><label>دلیل دقیق بن<textarea name="reason" required minlength="5" maxlength="1000" rows="4" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></textarea></label><small class="footnote">حساب پس از ثبت از ورود جدید منع می‌شود. بن دائمی در Auth با دوره بسیار طولانی اعمال می‌شود و تا زمان رفع دستی ادامه دارد.</small><button class="modal-submit">تأیید بن حساب</button></form>');
  $("#banAccountForm").onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');
    const f=Object.fromEntries(new FormData(form));const reason=String(f.reason).trim();if(reason.length<5)return;
    const hours=f.duration==="permanent"?0:Number(f.duration);button.disabled=true;button.textContent="در حال اعمال بن…";
    try{
      const result=await callAction({target_user_id:user.id,target_type:"user",action:"ban",duration_hours:hours,reason});
      const refreshed=await loadDirectory(currentPage);const updated=refreshed?.find(item=>item.id===user.id);if(!updated)throw new Error("وضعیت تازهٔ حساب از سرور دریافت نشد؛ نتیجهٔ بن قابل تأیید نیست.");
      const isBanned=!!updated?.banned_until&&new Date(updated.banned_until)>new Date();
      const hasAccountRestriction=(updated?.restrictions||[]).some(item=>item.scope==="account"&&(!item.expires_at||new Date(item.expires_at)>new Date()));
      if(!isBanned&&!hasAccountRestriction)throw new Error("پاسخ موفق دریافت شد اما بن در فهرست حساب تأیید نشد.");
      toast(result.audit_warning?"بن اعمال شد؛ ثبت تاریخچه هشدار دارد.":"بن حساب اعمال و تأیید شد.");
      if(updated)openAccount(updated);else $("#adminCenterModal")?.remove();
    }catch(err){toast(err.message,true);button.disabled=false;button.textContent="تأیید بن حساب";}
  };
}
async function scoreForm(user){
  if(!["owner","admin"].includes(role))return;
  modal("تنظیم امتیاز · "+(user.display_name||"کاربر"),'<form id="accountScoreForm" style="display:grid;gap:11px;font:12px Vazirmatn">'+
    '<label>نوع امتیاز<select name="score_type" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"><option value="league">امتیاز لیگ هفتهٔ جاری</option><option value="reputation">اعتبار پروفایل</option><option value="both">هر دو امتیاز</option></select></label>'+
    '<label>مقدار جدید امتیاز<input name="points" type="number" min="0" max="1000000" step="1" value="'+Number(user.reputation||0)+'" required style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></label>'+
    '<label>دلیل تغییر (اجباری)<textarea name="reason" minlength="5" maxlength="1000" required rows="3" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></textarea></label>'+
    '<small class="footnote">تغییر از سمت سرور مجوزسنجی می‌شود و مقدار قبلی و جدید در تاریخچهٔ مدیریتی ثبت خواهد شد.</small><button type="submit" class="modal-submit">ثبت امتیاز</button></form>');
  const form=$("#accountScoreForm");if(!form)return;
  form.addEventListener("submit",async event=>{
    event.preventDefault();const values=Object.fromEntries(new FormData(form));const points=Number(values.points),reason=String(values.reason||"").trim();
    if(!Number.isInteger(points)||points<0||points>1000000||reason.length<5){toast("مقدار امتیاز یا دلیل معتبر نیست.",true);return;}
    const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="در حال ثبت…";
    try{
      const result=await callAction({target_user_id:user.id,target_type:"user",action:"adjust_score",score_type:String(values.score_type),points,reason});
      const refreshed=await loadDirectory(currentPage);const updated=refreshed?.find(item=>item.id===user.id);
      if(!updated)throw new Error("امتیاز ثبت شد اما فهرست تازهٔ کاربر دریافت نشد.");
      toast("امتیاز با موفقیت ثبت شد."+(result.audit_warning?" هشدار در ثبت تاریخچه وجود دارد.":""));
      openAccount(updated);
    }catch(error){toast(error.message||"تغییر امتیاز ناموفق بود.",true);button.disabled=false;button.textContent="ثبت امتیاز";}
  });
}
async function showUserHistory(user){
  if(!["owner","admin"].includes(role))return;
  modal("تاریخچهٔ کامل · "+(user.display_name||"کاربر"),'<p class="footnote">در حال دریافت تاریخچه از سرور امن…</p>');
  const {data,error}=await client.functions.invoke("admin-user-history",{body:{target_user_id:user.id}});
  if(error||!data?.profile){const detail=data?.error||error?.message||"پاسخ نامعتبر سرور";modal("تاریخچهٔ کامل · "+(user.display_name||"کاربر"),'<p class="footnote">'+esc(detail)+'</p>');return;}
  const p=data.profile;
  const section=(title,items,render,empty)=>'<section style="margin:12px 0"><b>'+title+'</b>'+(items?.length?items.map(render).join(""):'<p class="footnote">'+empty+'</p>')+'</section>';
  const actionItems=section("اقدامات مدیریتی",data.moderation_actions,x=>'<article style="padding:9px;margin:7px 0;border:1px solid #e4edf1;border-radius:10px"><b>'+esc(x.action)+'</b><p>'+esc(x.reason)+'</p><small>'+esc(date(x.created_at))+' · '+esc(x.expires_at?date(x.expires_at):"بدون انقضا")+'</small><small style="display:block;color:#8498a3">'+esc(JSON.stringify(x.metadata||{}))+'</small></article>',"اقدامی ثبت نشده است.");
  const scoreItems=section("امتیازهای هفتگی",data.weekly_scores,x=>'<article style="padding:8px;margin:6px 0;border:1px solid #e4edf1;border-radius:10px"><b>'+Number(x.points).toLocaleString("fa-IR")+' امتیاز</b><small style="display:block">'+esc(x.week_start)+' · '+Number(x.contribution_count||0).toLocaleString("fa-IR")+' مشارکت</small></article>',"امتیاز هفتگی ثبت نشده است.");
  const eventItems=section("رویدادهای امتیاز",data.score_events,x=>'<article style="padding:8px;margin:6px 0;border:1px solid #e4edf1;border-radius:10px"><b>'+esc(x.event_type)+' · +'+Number(x.points).toLocaleString("fa-IR")+'</b><small style="display:block">'+esc(date(x.created_at))+'</small></article>',"رویدادی ثبت نشده است.");
  const restrictionItems=section("محدودیت‌ها و سوابق بن",data.restrictions,x=>'<article style="padding:8px;margin:6px 0;border:1px solid #e4edf1;border-radius:10px"><b>'+esc(x.scope)+'</b><p>'+esc(x.reason)+'</p><small>'+esc(date(x.created_at))+' · '+esc(x.revoked_at?"رفع‌شده":"ثبت‌شده")+' · '+esc(x.expires_at?date(x.expires_at):"دائم")+'</small></article>',"محدودیتی ثبت نشده است.");
  const appealItems=section("اعتراض‌ها",data.appeals,x=>'<article style="padding:8px;margin:6px 0;border:1px solid #e4edf1;border-radius:10px"><b>'+esc(x.status)+'</b><p>'+esc(x.reason)+'</p><small>'+esc(date(x.created_at))+(x.review_note?" · "+esc(x.review_note):"")+'</small></article>',"اعتراضی ثبت نشده است.");
  modal("تاریخچهٔ کامل · "+(p.display_name||"کاربر"),'<div style="max-height:70vh;overflow:auto;font:11px Vazirmatn"><div style="padding:11px;background:#f1f7f9;border-radius:12px;line-height:2"><b>'+esc(p.display_name)+'</b> · @'+esc(p.username||"—")+'<br>اعتبار پروفایل: '+Number(p.reputation||0).toLocaleString("fa-IR")+'<br>پرمیوم: '+(p.premium_tick?"فعال":"غیرفعال")+' · تیک آبی: '+(p.blue_tick?"فعال":"غیرفعال")+' · کاربر فعال: '+(p.active_user?"بله":"خیر")+'</div>'+scoreItems+eventItems+actionItems+restrictionItems+appealItems+'</div>');
}
async function privilegesForm(user){
  if(!["owner","admin"].includes(role))return;
  const {data:badges,error:badgeError}=await client.from("badges").select("id,title,icon,active").order("title");
  if(badgeError){toast("فهرست نشان‌ها دریافت نشد: "+badgeError.message,true);return;}
  const badgeOptions=(badges||[]).map(b=>'<option value="'+esc(b.id)+'" '+(!b.active?'disabled':'')+'>'+esc((b.icon||"✦")+" "+b.title)+(!b.active?' · غیرفعال':'')+'</option>').join("");
  modal("مدیریت امکانات · "+(user.display_name||"کاربر"),'<form id="accountPrivilegesForm" style="display:grid;gap:10px;font:12px Vazirmatn">'+
    '<label>عملیات<select name="action" required style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px">'+
    '<option value="grant_premium">اعطای پرمیوم</option><option value="revoke_premium">برداشتن پرمیوم</option><option value="grant_blue_tick">اعطای تیک آبی</option><option value="revoke_blue_tick">برداشتن تیک آبی</option><option value="grant_active_user">اعطای نشان کاربر فعال</option><option value="revoke_active_user">برداشتن نشان کاربر فعال</option><option value="grant_badge">اعطای نشان اختصاصی</option><option value="revoke_badge">برداشتن نشان اختصاصی</option><option value="grant_ai_tokens">هدیهٔ توکن هوش مصنوعی</option><option value="warn">ارسال اخطار</option><option value="restrict_post">محدودیت انتشار</option><option value="restrict_comment">محدودیت دیدگاه</option><option value="restrict_chat">محدودیت گفتگو</option><option value="restrict_social">محدودیت تعامل اجتماعی</option><option value="suspend">تعلیق موقت حساب</option></select></label>'+
    '<label>مدت اقدام (ساعت؛ برای پرمیوم خالی = دائمی، برای محدودیت/تعلیق الزامی)<input name="duration_hours" type="number" min="1" max="8760" placeholder="مثلاً ۷۲۰ برای ۳۰ روز" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></label>'+
    '<label>مقدار توکن هدیه<input name="tokens" type="number" min="1" max="100000" placeholder="۱ تا ۱۰۰٬۰۰۰" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></label>'+
    '<label>نشان اختصاصی<select name="badge_id" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px">'+badgeOptions+'</select></label>'+
    '<label>دلیل اقدام (اجباری)<textarea name="reason" minlength="5" maxlength="1000" required rows="3" style="display:block;width:100%;padding:11px;border:1px solid #dce7ec;border-radius:10px"></textarea></label>'+
    '<small class="footnote">عملیات در سرور مجوزسنجی و در تاریخچهٔ مدیریتی ثبت می‌شود. لغو پرمیوم ممکن است ظاهرهای ویژه را به حالت پیش‌فرض برگرداند.</small><button type="submit" class="modal-submit">ثبت و تأیید عملیات</button></form>');
  const form=$("#accountPrivilegesForm");if(!form)return;const actionSelect=form.elements.action;
  const sync=()=>{form.elements.duration_hours.disabled=!["grant_premium","restrict_post","restrict_comment","restrict_chat","restrict_social","suspend"].includes(actionSelect.value);form.elements.tokens.disabled=actionSelect.value!=="grant_ai_tokens";form.elements.badge_id.disabled=!actionSelect.value.includes("_badge");};
  actionSelect.addEventListener("change",sync);sync();
  form.addEventListener("submit",async event=>{
    event.preventDefault();const values=Object.fromEntries(new FormData(form));const action=String(values.action),reason=String(values.reason||"").trim();
    if(reason.length<5){toast("دلیل اقدام باید حداقل ۵ نویسه باشد.",true);return;}
    const tokens=Number(values.tokens||0);if(action==="grant_ai_tokens"&&(!Number.isInteger(tokens)||tokens<1||tokens>100000)){toast("مقدار توکن باید بین ۱ تا ۱۰۰٬۰۰۰ باشد.",true);return;}
    const duration=Number(values.duration_hours||0);if(["grant_premium","restrict_post","restrict_comment","restrict_chat","restrict_social","suspend"].includes(action)&&values.duration_hours&&(!Number.isInteger(duration)||duration<1||duration>8760)){toast("مدت اقدام باید بین ۱ تا ۸۷۶۰ ساعت باشد.",true);return;}if(["restrict_post","restrict_comment","restrict_chat","restrict_social","suspend"].includes(action)&&duration<1){toast("برای محدودیت و تعلیق باید مدت را مشخص کنی.",true);return;}
    if(action.includes("_badge")&&!values.badge_id){toast("برای مدیریت نشان، یک نشان انتخاب کن.",true);return;}
    const submit=form.querySelector('button[type="submit"]');submit.disabled=true;submit.textContent="در حال ثبت و بررسی…";
    try{
      const payload={target_user_id:user.id,target_type:"user",action,reason};
      if(["grant_premium","restrict_post","restrict_comment","restrict_chat","restrict_social","suspend"].includes(action)&&duration>0)payload.duration_hours=duration;
      if(action==="grant_ai_tokens")payload.tokens=tokens;
      if(action.includes("_badge"))payload.badge_id=String(values.badge_id);
      const result=await callAction(payload);
      const refreshed=await loadDirectory(currentPage),updated=refreshed?.find(item=>item.id===user.id);
      if(!updated)throw new Error("عملیات ارسال شد اما وضعیت تازهٔ کاربر از سرور تأیید نشد؛ فهرست را بازخوانی کن.");
      const checks={grant_premium:updated.premium_tick,revoke_premium:!updated.premium_tick,grant_blue_tick:updated.blue_tick,revoke_blue_tick:!updated.blue_tick,grant_active_user:updated.active_user,revoke_active_user:!updated.active_user};
      if(Object.hasOwn(checks,action)&&!checks[action])throw new Error("وضعیت جدید در فهرست کاربران تأیید نشد.");
      toast(action==="grant_ai_tokens"?"هدیهٔ "+tokens.toLocaleString("fa-IR")+" توکن ثبت شد.":"عملیات با موفقیت ثبت شد."+(result.audit_warning?" هشدار در ثبت تاریخچه وجود دارد.":""));
      openAccount(updated);
    }catch(error){toast(error.message||"عملیات ناموفق بود.",true);submit.disabled=false;submit.textContent="ثبت و تأیید عملیات";}
  });
}
async function loadAppeals(){
  if(!["owner","admin","moderator"].includes(role))return;
  const host=$("#appealsList");if(!host)return;
  host.innerHTML='<p class="footnote">در حال دریافت اعتراض‌ها از سرور امن…</p>';
  const {data,error}=await client.functions.invoke("admin-appeal-details",{body:{}});
  if(error||!data?.appeals){host.innerHTML='<p class="footnote">اعتراض‌ها دریافت نشدند. تابع امن admin-appeal-details باید فعال باشد.</p>';return;}
  const appeals=data.appeals;
  if(!appeals.length){host.innerHTML='<p class="footnote">اعتراض در انتظار بررسی وجود ندارد.</p>';return;}
  host.innerHTML=appeals.map(a=>{const p=a.user||{};return '<article class="queue-item"><div class="thumb text">⚖</div><div class="queue-info"><b>'+esc(p.display_name||"کاربر")+' · @'+esc(p.username||"—")+'</b><p>'+esc(a.reason)+'</p><small>'+esc(date(a.created_at))+' · '+esc(a.status)+'</small></div><div class="actions"><button class="approve" data-appeal-accept="'+esc(a.id)+'">پذیرش</button><button class="reject" data-appeal-reject="'+esc(a.id)+'">رد</button></div></article>';}).join("");
  host.querySelectorAll("[data-appeal-accept]").forEach(b=>b.onclick=()=>reviewAppeal(b.dataset.appealAccept,"accepted",b));
  host.querySelectorAll("[data-appeal-reject]").forEach(b=>b.onclick=()=>reviewAppeal(b.dataset.appealReject,"rejected",b));
}
async function reviewAppeal(id,status,triggerButton){
  if(!["owner","admin","moderator"].includes(role))return;
  const accepted=status==="accepted";
  const note=await askReason({title:accepted?"پذیرش اعتراض کاربر":"رد اعتراض کاربر",description:accepted?"با پذیرش اعتراض، بن ورود و محدودیت کامل حساب لغو می‌شود.":"با رد اعتراض، محدودیت فعلی حساب بدون تغییر باقی می‌ماند.",label:"یادداشت بررسی",submitLabel:accepted?"پذیرش اعتراض و رفع بن":"ثبت رد اعتراض"});
  if(!note)return;
  const oldText=triggerButton?.textContent;
  if(triggerButton){triggerButton.disabled=true;triggerButton.textContent="در حال ثبت…";}
  try{
    const result=await callAction({target_user_id:null,target_type:"user",action:"resolve_appeal",appeal_id:id,appeal_status:status,reason:note});
    if(result.action!=="resolve_appeal")throw new Error("پاسخ سرور با اقدام درخواستی مطابقت ندارد.");
    toast(accepted?"اعتراض پذیرفته شد و بن حساب رفع شد.":"اعتراض رد شد.");
    await Promise.all([loadAppeals(),loadDirectory(currentPage)]);
  }catch(e){toast(e.message,true);await loadAppeals();}
  finally{if(triggerButton?.isConnected){triggerButton.disabled=false;triggerButton.textContent=oldText||"ثبت";}}
}
const contentTable={post:"posts",comment:"comments",story:"stories",chat_message:"chat_messages",direct_message:"direct_messages",advertisement:"ad_campaigns",weather_observation:"weather_observations"};
async function loadDetailedReports(){
  if(!["owner","admin","moderator"].includes(role))return;
  const host=$("#reportsDetailList");if(!host)return;
  host.innerHTML='<p class="footnote">در حال دریافت گزارش‌ها و شواهد اصلی از سرور امن…</p>';
  const {data,error}=await client.functions.invoke("admin-report-details",{body:{}});
  if(error||!data?.reports){host.innerHTML='<p class="footnote">جزئیات گزارش‌ها دریافت نشدند. تابع امن admin-report-details باید روی Supabase فعال باشد.</p>';return;}
  const reports=data.reports;
  if(!reports.length){host.innerHTML='<p class="footnote">گزارش باز وجود ندارد.</p>';return;}
  host.innerHTML=reports.map(r=>{
    const reporter=r.reporter||{},reported=r.reported_user||{},item=r.reported_content;
    const original=item?(item.body||item.caption||item.title||item.description||item.details||item.content||"محتوای متنی ثبت نشده است."):"محتوای اصلی دریافت نشد یا قبلاً حذف شده است.";
    const media=item?.media_path||item?.creative_path||"";
    const evidenceMeta=item?[item.city,item.neighborhood,item.observation_type,item.temperature_c!=null?"دما: "+item.temperature_c+"°":null,item.wind_speed_kmh!=null?"باد: "+item.wind_speed_kmh+" km/h":null,item.precipitation_mm!=null?"بارش: "+item.precipitation_mm+" mm":null,item.observed_at?date(item.observed_at):null].filter(Boolean).join(" · "):"";
    const canHide=["post","comment","story","chat_message","direct_message","advertisement","profile"].includes(r.target_type);
    return '<article class="panel" style="margin:10px 0;padding:14px;border-radius:14px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>⚑ '+esc(r.reason)+' · '+esc(r.target_type)+'</b><small>'+esc(date(r.created_at))+' · '+esc(r.tracking_code)+'</small></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin:10px 0"><div class="security-note"><b>گزارش‌دهنده</b><br>'+esc(reporter.display_name||"حساب ناشناس")+' · @'+esc(reporter.username||"—")+'</div><div class="security-note"><b>گزارش‌شده</b><br>'+esc(reported.display_name||"نامشخص")+' · @'+esc(reported.username||"—")+'</div></div><div style="background:var(--surface,#f4f8fa);padding:12px;border-radius:12px"><b>محتوای گزارش‌شده</b><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(original)+'</p>'+(evidenceMeta?'<small>'+esc(evidenceMeta)+'</small>':"")+(media?'<small>مسیر رسانه: '+esc(media)+'</small>':"")+'</div><p>'+esc(r.details||"بدون توضیح تکمیلی")+'</p><div class="actions">'+(canHide?'<button class="approve" data-report-hide="'+esc(r.id)+'" data-type="'+esc(r.target_type)+'" data-id="'+esc(r.target_id)+'">مخفی‌سازی</button>':"")+'<button class="report" data-report-close="'+esc(r.id)+'">بستن گزارش</button></div></article>';
  }).join("");
  host.querySelectorAll("[data-report-hide]").forEach(b=>b.onclick=async()=>{
    const reason=await askReason({title:"مخفی‌سازی محتوای گزارش‌شده",description:"محتوا از دید کاربران خارج می‌شود و گزارش پس از موفقیت عملیات بسته خواهد شد.",label:"دلیل مخفی‌سازی",submitLabel:"مخفی‌سازی و بستن گزارش"});
    if(!reason)return;
    b.disabled=true;
    try{
      await callAction({target_user_id:null,target_type:b.dataset.type,target_id:b.dataset.id,action:"hide_content",reason});
      try{await callAction({target_user_id:null,target_type:"user",action:"resolve_report",report_id:b.dataset.reportHide,report_status:"resolved",reason});toast("محتوا مخفی شد و گزارش بسته شد.");}
      catch(error){toast("محتوا مخفی شد، اما بستن گزارش ناموفق بود: "+error.message,true);}
      await loadDetailedReports();
    }catch(e){toast(e.message,true);b.disabled=false;}
  });
  host.querySelectorAll("[data-report-close]").forEach(b=>b.onclick=async()=>{
    const reason=await askReason({title:"بستن گزارش",description:"گزارش به‌عنوان بررسی‌شده و فاقد اقدام بیشتر بسته می‌شود.",label:"دلیل بستن گزارش",submitLabel:"ثبت و بستن گزارش"});
    if(!reason)return;
    b.disabled=true;
    try{await callAction({target_user_id:null,target_type:"user",action:"resolve_report",report_id:b.dataset.reportClose,report_status:"dismissed",reason});toast("گزارش بسته شد.");await loadDetailedReports();}
    catch(e){toast(e.message,true);b.disabled=false;}
  });
}
async function activateSession(session){
  if(!session?.user){role=null;initializedUserId=null;pendingUserId=null;$("#adminDirectoryPanel")?.remove();$("#adminAppealsPanel")?.remove();$("#adminReportsDetailPanel")?.remove();return;}
  const userId=session.user.id;if(initializedUserId===userId||pendingUserId===userId)return;pendingUserId=userId;
  try{
    const {data:staff,error}=await client.from("admin_users").select("role").eq("user_id",userId).maybeSingle();
    if(error)throw error;if(!staff?.role){role=null;toast("این حساب دسترسی مدیریت کاربران ندارد.",true);return;}
    role=staff.role;initializedUserId=userId;injectPanels();
    if(!["owner","admin"].includes(role)&&$("#adminDirectoryPanel"))$("#adminDirectoryPanel").hidden=true;
    if(!["owner","admin","moderator"].includes(role)){if($("#adminAppealsPanel"))$("#adminAppealsPanel").hidden=true;if($("#adminReportsDetailPanel"))$("#adminReportsDetailPanel").hidden=true;}
    if(["owner","admin"].includes(role))await loadDirectory(1);
    if(["owner","admin","moderator"].includes(role))await Promise.all([loadAppeals(),loadDetailedReports()]);
  }catch(error){console.error("Admin user center session:",error);toast("اتصال مرکز مدیریت کاربران ناموفق بود: "+error.message,true);}
  finally{if(pendingUserId===userId)pendingUserId=null;}
}
async function init(){
  if(!cfg.supabaseUrl||!cfg.publishableKey){toast("تنظیمات اتصال پنل مدیریت در دسترس نیست.",true);return;}
  client=createClient(cfg.supabaseUrl,cfg.publishableKey,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:true}});
  // Subscribe before getSession: admins may sign in after this module has loaded.
  client.auth.onAuthStateChange((_event,session)=>{Promise.resolve().then(()=>activateSession(session));});
  const {data,error}=await client.auth.getSession();if(error)throw error;await activateSession(data.session);
}
init().catch(error=>{console.error("Admin user center:",error);toast("مرکز مدیریت کاربران بارگذاری نشد.",true);});