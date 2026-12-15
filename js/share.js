import { toast } from './core.js';

// Share any panel as an image. The panel is re-laid out at desktop width (so phones get the full
// table, not the cropped mobile view), branded, and handed to the phone's share sheet; desktops
// download the PNG. Buttons carry the target id and the caption for the image header.

export const shareButton = (id, caption = '') =>
  `<button class="share-button" data-share="${id}" data-caption="${caption.replace(/"/g, '&quot;')}" title="Save or share this as an image">Share ↗</button>`;

let h2cPromise;
const loadH2C = () => h2cPromise || (h2cPromise = new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
  s.onload = () => resolve(window.html2canvas);
  s.onerror = () => { h2cPromise = null; reject(Error('Could not load the image tool. Check your connection.')); };
  document.head.appendChild(s);
}));

export async function shareSection(id, btn) {
  const el = document.getElementById(id);
  if (!el || btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Preparing…';
  try {
    const h2c = await loadH2C();
    const title = el.querySelector('h2')?.textContent || 'The Combine';
    const caption = btn.dataset.caption || '';
    const canvas = await h2c(el, {
      backgroundColor: '#0d1b15', scale: 2, logging: false, useCORS: true,
      windowWidth: 1240, windowHeight: 1600, scrollX: 0, scrollY: -window.scrollY,
      onclone: doc => {
        const c = doc.getElementById(id);
        c.classList.add('share-shot');
        const cap = doc.createElement('span');
        cap.textContent = caption;
        c.insertAdjacentHTML('afterbegin', '<div class="share-brand"><b>THE COMBINE</b></div>');
        c.firstElementChild.appendChild(cap);
        c.insertAdjacentHTML('beforeend', '<div class="share-foot">the-combine.ca</div>');
      },
    });
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    const file = new File([blob], `combine-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `The Combine: ${title}` });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Image saved to your downloads.');
    }
  } catch (e) {
    if (e?.name !== 'AbortError') toast(e?.message || 'Could not create the image.');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// One delegated listener serves every Share button, including ones rendered later.
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-share]');
  if (btn) shareSection(btn.dataset.share, btn);
});
