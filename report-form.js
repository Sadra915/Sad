// ==========================================================
// report-form.js — فرم ارسال گزارش کاربران برای سایت «اوج»
// این فایل رو کنار فایل‌های JS اصلی سایت قرار بده و در HTML
// با <script type="module" src="report-form.js"></script> صداش بزن
// ==========================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const OWJ_CONFIG = window.OWJ_CONFIG ?? {};
if (!OWJ_CONFIG.supabaseUrl || !OWJ_CONFIG.publishableKey) {
  throw new Error("پیکربندی اوج بارگذاری نشده است؛ runtime-config.js را پیش از report-form.js قرار دهید.");
}
const supabase = createClient(OWJ_CONFIG.supabaseUrl, OWJ_CONFIG.publishableKey);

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

    if (!description) {
      throw new Error('توضیحات گزارش الزامی است.');
    }

    let photo_url = null;

    if (file) {
      const ext = file.name.split('.').pop();
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase
        .storage
        .from('report-photos')
        .upload(path, file);

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase
        .storage
        .from('report-photos')
        .getPublicUrl(path);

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
    statusEl.textContent = '❌ خطا در ارسال گزارش: ' + (err.message || 'دوباره تلاش کنید.');
  } finally {
    submitBtn.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const form = document.querySelector('#reportForm');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitReport(form);
  });
});

// نمایش گزارش‌های تاییدشده در سایت
export async function loadApprovedReports(containerSelector) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const { data, error } = await supabase
    .from('reports')
    .select('*')
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    console.error(error);
    return;
  }

  container.innerHTML = data.map(r => `
    <div class="report-card">
      ${r.photo_url ? `<img src="${r.photo_url}" alt="گزارش" loading="lazy">` : ''}
      <p>${r.description}</p>
      <small>${r.city ? r.city + ' • ' : ''}${r.reporter_name || 'کاربر ناشناس'} • ${new Date(r.created_at).toLocaleDateString('fa-IR')}</small>
    </div>
  `).join('');
}
