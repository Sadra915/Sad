(() => {
  const target = new Date("2026-12-12T22:00:00+03:30").getTime();
  const byId = (id) => document.getElementById(id);
  const reveal = byId("revealLink");
  const note = byId("countdownNote");
  const pad = (n) => String(Math.max(0, n)).padStart(2, "0").replace(/\\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);

  function tick() {
    const remaining = Math.max(0, target - Date.now());
    if (remaining === 0) {
      byId("hours").textContent = "۰۰";
      byId("minutes").textContent = "۰۰";
      byId("seconds").textContent = "۰۰";
      note.textContent = "لحظهٔ رونمایی رسید؛ دنیای تازهٔ اوج آماده است.";
      reveal.hidden = false;
      return;
    }
    const total = Math.floor(remaining / 1000);
    byId("hours").textContent = pad(Math.floor(total / 3600));
    byId("minutes").textContent = pad(Math.floor((total % 3600) / 60));
    byId("seconds").textContent = pad(total % 60);
  }

  function particles() {
    const canvas = byId("skyParticles");
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let width = 0, height = 0, dots = [];
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.6);
      width = window.innerWidth; height = window.innerHeight;
      canvas.width = Math.floor(width * ratio); canvas.height = Math.floor(height * ratio);
      canvas.style.width = width + "px"; canvas.style.height = height + "px";
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(42, Math.max(16, Math.round(width / 30)));
      dots = Array.from({length: count}, () => ({x:Math.random()*width,y:Math.random()*height,r:1+Math.random()*2.2,s:.12+Math.random()*.32,a:.16+Math.random()*.3}));
    };
    const draw = () => {
      ctx.clearRect(0,0,width,height);
      for (const d of dots) {
        d.y -= d.s; d.x += Math.sin(d.y/75)*.12;
        if (d.y < -8) { d.y = height + 8; d.x = Math.random()*width; }
        ctx.beginPath(); ctx.arc(d.x,d.y,d.r,0,Math.PI*2);
        ctx.fillStyle = "rgba(102,160,181," + d.a + ")"; ctx.fill();
      }
      requestAnimationFrame(draw);
    };
    resize(); window.addEventListener("resize", resize, {passive:true}); draw();
  }

  tick();
  window.setInterval(tick, 250);
  particles();
})();