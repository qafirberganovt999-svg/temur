const $ = id => document.getElementById(id);
const log = $('log'), form = $('form'), text = $('text'), send = $('send'), clear = $('clear');
const empty = $('empty');
let history = [];
let code = '';

function bubble(role, value) {
  empty.remove();
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  el.textContent = value;
  log.append(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const q = text.value.trim();
  if (!q || send.disabled) return;
  if (!code) code = prompt('Kirish kodini yozing:') || '';
  if (!code) return;
  send.disabled = clear.disabled = true;
  text.value = '';
  bubble('user', q);
  const out = bubble('assistant', 'O‘ylayapman…');
  let answer = '';
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Access-Code': encodeURIComponent(code) },
      body: JSON.stringify({ messages: [...history.slice(-20), { role: 'user', content: q }] })
    });
    if (!res.ok) {
      if (res.status === 401) code = '';
      throw new Error(await res.text());
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5)); } catch { continue; }
        if (ev.type === 'response.output_text.delta') {
          answer += ev.delta;
          out.textContent = answer;
          log.scrollTop = log.scrollHeight;
        } else if (ev.type === 'error' || ev.type === 'response.failed') {
          throw new Error(ev.message || ev.response?.error?.message || 'Model xatosi');
        }
      }
    }
    if (!answer) throw new Error('Javob kelmadi, qayta urinib ko‘ring.');
    history.push({ role: 'user', content: q }, { role: 'assistant', content: answer });
  } catch (err) {
    out.textContent = 'Xato: ' + err.message;
    text.value = q;
  }
  send.disabled = clear.disabled = false;
});

text.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
});

clear.addEventListener('click', () => { history = []; log.replaceChildren(empty); });
