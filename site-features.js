// ==========================================================
// site-features.js — همه‌ی منطق سمت کاربر برای سایت «اوج»
// این فایل رو کنار index.html قرار بده و در HTML صداش بزن:
// <script type="module" src="site-features.js"></script>
// ==========================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const OWJ_CONFIG = window.OWJ_CONFIG ?? {};
if (!OWJ_CONFIG.supabaseUrl || !OWJ_CONFIG.publishableKey) {
  throw new Error("پیکربندی اوج بارگذاری نشده است؛ runtime-config.js را پیش از site-features.js قرار دهید.");
}
const supabase = createClient(OWJ_CONFIG.supabaseUrl, OWJ_CONFIG.publishableKey);

// ==========================================================
// 1) فرم ارسال گزارش کاربران
// ==========================================================
async function submitReport(formEl) {
  const statusEl = formEl.querySelector('[data-status]');
  const submitBtn = formEl.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  statusEl.textContent = 'در حال ارسال...';

  try {
    const name = formEl.querySelector('[name="reporter_name"]').value.trim();
    const city = formEl.querySelector('[name="city"]').value.trim();
    const description = formEl.querySelector('[name="description"]').value.trim();
    const fileInput = formEl.querySelector('[name="photo"]');
    const file = fileInput.files[0];

    if (!description) throw new Error('توضیحات گزارش الزامی است.');

    let photo_url = null;
    if (file) {
      const ext = file.name.split('.').pop();
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from('report-photos').upload(path, file);
      if (uploadError) throw uploadError;
      const { data: publicUrlData } = supabase.storage.from('report-photos').getPublicUrl(path);
      photo_url = publicUrlData.publicUrl;
    }

    const { error: insertError } = await supabase
      .from('reports')
      .insert({ reporter_name: name || null, city: city || null, description, photo_url });
    if (insertError) throw insertError;

    statusEl.textContent = '✅ گزارش شما ثبت شد و پس از تایید ادمین نمایش داده می‌شود.';
    formEl.reset();
  } catch (err) {
    console.error(err);
    statusEl.textContent = '❌ خطا: ' + (err.message || 'دوباره تلاش کنید.');
  } finally {
    submitBtn.disabled = false;
  }
}

// ==========================================================
// 2) نمایش گزارش‌های تاییدشده + لایک
// ==========================================================
const likedReportsKey = 'owj_liked_reports';
function getLikedReports() {
  try { return JSON.parse(localStorage.getItem(likedReportsKey)) || []; }
  catch { return []; }
}
function markReportLiked(id) {
  const liked = getLikedReports();
  liked.push(id);
  localStorage.setItem(likedReportsKey, JSON.stringify(liked));
}

async function loadApprovedReports(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const { data, error } = await supabase
    .from('reports')
    .select('*')
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) { console.error(error); return; }

  const liked = getLikedReports();

  container.innerHTML = data.map(r => `
    <div class="report-card" data-id="${r.id}">
      ${r.photo_url ? `<img src="${r.photo_url}" alt="گزارش" loading="lazy">` : ''}
      <p>${r.description}</p>
      <small>${r.city ? r.city + ' • ' : ''}${r.reporter_name || 'کاربر ناشناس'} • ${new Date(r.created_at).toLocaleDateString('fa-IR')}</small>
      <button class="like-btn" ${liked.includes(r.id) ? 'disabled' : ''}>
        👍 <span class="like-count">${r.likes || 0}</span>
      </button>
    </div>
  `).join('');

  container.querySelectorAll('.like-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const card = btn.closest('.report-card');
      const id = card.dataset.id;
      btn.disabled = true;
      const { data: newLikes, error } = await supabase.rpc('increment_report_likes', { report_id: id });
      if (!error && newLikes !== null) {
        btn.querySelector('.like-count').textContent = newLikes;
        markReportLiked(id);
      } else {
        btn.disabled = false;
      }
    });
  });
}

// ==========================================================
// 3) پیام‌های زنده کانال ایتا
// ==========================================================
async function loadEitaaFeed(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const { data, error } = await supabase
    .from('eitaa_messages')
    .select('*')
    .order('posted_at', { ascending: false })
    .limit(15);

  if (error) { container.textContent = 'خطا در بارگذاری پیام‌ها.'; return; }
  if (!data.length) { container.textContent = 'پیامی یافت نشد.'; return; }

  container.innerHTML = data.map(m => `
    <div class="eitaa-card">
      ${m.text ? `<p>${m.text}</p>` : ''}
      ${m.image_link ? `<img src="${m.image_link}" loading="lazy">` : ''}
      <small>${m.posted_at ? new Date(m.posted_at).toLocaleString('fa-IR') : ''}</small>
    </div>
  `).join('');
}

function subscribeEitaaLive(containerSelector) {
  supabase
    .channel('eitaa_messages_changes')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'eitaa_messages' }, () => {
      loadEitaaFeed(containerSelector);
    })
    .subscribe();
}

// ==========================================================
// 4) هشدارهای دستی ادمین
// ==========================================================
async function loadAlerts(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const { data, error } = await supabase
    .from('alerts')
    .select('*')
    .eq('active', true)
    .order('created_at', { ascending: false });

  if (error || !data.length) { container.innerHTML = ''; return; }

  container.innerHTML = data.map(a => `
    <div class="alert-banner severity-${a.severity}">
      <strong>${a.title}</strong>
      <p>${a.message}</p>
    </div>
  `).join('');
}

// ==========================================================
// 5) شهرهای مورد علاقه (فقط در مرورگر کاربر ذخیره می‌شه)
// ==========================================================
const favoritesKey = 'owj_favorite_cities';
const ALL_CITIES = ['بیرجند', 'قاین', 'فردوس', 'طبس', 'نهبندان', 'سربیشه', 'بشرویه', 'درمیان', 'زیرکوه', 'خوسف'];

function getFavoriteCities() {
  try { return JSON.parse(localStorage.getItem(favoritesKey)) || []; }
  catch { return []; }
}
function toggleFavoriteCity(city) {
  let favs = getFavoriteCities();
  favs = favs.includes(city) ? favs.filter(c => c !== city) : [...favs, city];
  localStorage.setItem(favoritesKey, JSON.stringify(favs));
  return favs;
}

function renderFavoritesWidget(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  function render() {
    const favs = getFavoriteCities();
    container.innerHTML = ALL_CITIES.map(city => `
      <button class="fav-city-btn ${favs.includes(city) ? 'active' : ''}" data-city="${city}">
        ${favs.includes(city) ? '⭐' : '☆'} ${city}
      </button>
    `).join('');

    container.querySelectorAll('.fav-city-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        toggleFavoriteCity(btn.dataset.city);
        render();
      });
    });
  }
  render();
}

// ==========================================================
// اجرای اولیه بعد از لود صفحه
// ==========================================================
document.addEventListener('DOMContentLoaded', () => {
  const reportForm = document.querySelector('#reportForm');
  if (reportForm) {
    reportForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitReport(reportForm);
    });
  }

  if (document.querySelector('#approvedReports')) loadApprovedReports('#approvedReports');
  if (document.querySelector('#eitaaFeed')) { loadEitaaFeed('#eitaaFeed'); subscribeEitaaLive('#eitaaFeed'); }
  if (document.querySelector('#alertsBanner')) loadAlerts('#alertsBanner');
  if (document.querySelector('#favoriteCities')) renderFavoritesWidget('#favoriteCities');
});
