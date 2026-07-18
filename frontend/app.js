const API_BASE = window.API_BASE || (
    !location.hostname || location.hostname === 'localhost' || location.hostname === '127.0.0.1'
        ? 'http://localhost:8000'
        : 'https://saksham-api.example.com'
);

const toasts = document.getElementById('toasts');

function init() {
    checkHealth();
    setupTabs();
    setupVideoInputs();
    setupDropzones();
    setupVideo();
    setupDoubt();
    setupStudy();
}

async function checkHealth() {
    try {
        const res = await fetch(`${API_BASE}/health`);
        const data = await res.json();
        setStatus(data.local_litert?.available ? 'local' : 'cloud');
    } catch {
        setStatus('offline');
        toast(`Backend not reachable at ${API_BASE}. Start it with: uvicorn saksham.main:app --port 8000`, 'error');
    }
}

function setStatus(state) {
    const el = document.getElementById('status');
    const label = el.querySelector('.status-label');
    if (state === 'local') { el.className = 'status online'; label.textContent = 'On-device'; }
    else if (state === 'cloud') { el.className = 'status online'; label.textContent = 'Cloud'; }
    else { el.className = 'status offline'; label.textContent = 'Offline'; }
}

function setupTabs() {
    document.querySelectorAll('.tab').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`${tab}-tab`).classList.add('active');
        });
    });
}

function setupVideoInputs() {
    document.querySelectorAll('.seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const type = btn.dataset.videoInput;
            document.getElementById('youtube-input').classList.toggle('hidden', type !== 'youtube');
            document.getElementById('upload-input').classList.toggle('hidden', type !== 'upload');
        });
    });
}

function setupDropzones() {
    dz('video-dropzone', 'video-file', 'video-file-name');
    dz('pdf-dropzone', 'pdf-file', 'pdf-file-name');
}

function dz(zoneId, inputId, nameId) {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    const name = document.getElementById(nameId);
    if (!zone || !input) return;
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', e => {
        e.preventDefault(); zone.classList.remove('dragover');
        if (e.dataTransfer.files.length) { input.files = e.dataTransfer.files; name.textContent = input.files[0].name; }
    });
    input.addEventListener('change', () => { if (input.files.length) name.textContent = input.files[0].name; });
}

function setupVideo() {
    document.getElementById('btn-process-video').addEventListener('click', processVideo);
}

async function processVideo() {
    const btn = document.getElementById('btn-process-video');
    const inputType = document.querySelector('.seg-btn.active').dataset.videoInput;
    const lang = document.getElementById('language').value;
    const url = document.getElementById('youtube-url').value;
    const file = document.getElementById('video-file').files[0];

    const form = new FormData();
    form.append('language', lang);

    if (inputType === 'youtube') {
        if (!url) return toast('Enter a YouTube URL', 'error');
        form.append('url', url);
    } else {
        if (!file) return toast('Upload a video file', 'error');
        form.append('video', file);
    }

    loading(btn, true);
    showProgress('video-progress', true);
    animateProgress('video-progress-fill', 'video-progress-text', [
        'Downloading video', 'Extracting audio', 'Transcribing', 'Translating with Gemma 4', 'Generating voice', 'Merging video',
    ]);
    hide('video-result');

    try {
        const endpoint = inputType === 'youtube' ? '/video/youtube' : '/video/upload';
        const res = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', body: form });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Processing failed');
        show('video-result', `
            <div class="result-head ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg><h3>Video dubbed</h3></div>
            <div class="result-body">
                <p><strong>Original:</strong> ${esc(data.original_text?.slice(0, 180))}...</p>
                <p><strong>Translation:</strong> ${esc(data.translated_text?.slice(0, 180))}...</p>
                <div class="result-actions"><a class="btn primary" href="${API_BASE}/video/download/${data.job_id}" download>Download video</a></div>
            </div>`);
        toast('Video dubbed', 'success');
    } catch (e) {
        errResult('video-result', e.message);
        toast(e.message, 'error');
    } finally {
        loading(btn, false);
        showProgress('video-progress', false);
    }
}

function setupDoubt() {
    document.getElementById('btn-ask-text').addEventListener('click', () => askDoubt());
    const rec = document.getElementById('btn-record');
    rec.addEventListener('mousedown', startRec);
    rec.addEventListener('mouseup', stopRec);
    rec.addEventListener('mouseleave', stopRec);
    rec.addEventListener('touchstart', e => { e.preventDefault(); startRec(); });
    rec.addEventListener('touchend', e => { e.preventDefault(); stopRec(); });
}

async function askDoubt(blob) {
    const btn = document.getElementById('btn-ask-text');
    const text = document.getElementById('doubt-text').value.trim();
    const lang = document.getElementById('language').value;
    const agentic = document.getElementById('agentic-mode').checked;
    const local = document.getElementById('prefer-local').checked;

    if (!blob && !text) return toast('Enter or speak your question', 'warning');

    loading(btn, true);
    hide('doubt-result');

    try {
        const form = new FormData();
        form.append('language', lang);
        form.append('agentic', agentic);
        form.append('prefer_local', local);
        let endpoint = '/doubt/text';
        if (blob) { form.append('audio', blob, 'question.webm'); endpoint = '/doubt/voice'; }
        else form.append('question', text);

        const res = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', body: form });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'No answer');

        const audio = data.audio_base64 ? `<audio controls src="data:audio/mp3;base64,${data.audio_base64}"></audio>` : '';
        const sources = data.sources?.length ? `<div class="sources"><h4>Sources</h4>${data.sources.map(s => `<div class="source-item">${esc(s.text?.slice(0, 160))}...</div>`).join('')}</div>` : '';
        show('doubt-result', `
            <div class="result-head ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg><h3>Answer ready</h3></div>
            <div class="result-body">
                ${data.question ? `<p><strong>Question:</strong> ${esc(data.question)}</p>` : ''}
                <p><strong>Answer:</strong> ${esc(data.answer)}</p>
                ${audio}${sources}
            </div>`);
        toast('Answer ready', 'success');
    } catch (e) {
        errResult('doubt-result', e.message);
        toast(e.message, 'error');
    } finally {
        loading(btn, false);
    }
}

let mediaRecorder, audioChunks = [];

async function startRec(e) {
    if (e) e.preventDefault();
    audioChunks = [];
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = ev => { if (ev.data.size) audioChunks.push(ev.data); };
        mediaRecorder.onstop = () => {
            const blob = new Blob(audioChunks, { type: 'audio/webm' });
            stream.getTracks().forEach(t => t.stop());
            askDoubt(blob);
        };
        mediaRecorder.start();
        document.getElementById('btn-record').classList.add('is-recording');
        document.getElementById('recording-indicator').classList.remove('hidden');
    } catch {
        toast('Microphone access denied', 'error');
    }
}

function stopRec(e) {
    if (e) e.preventDefault();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
    document.getElementById('btn-record').classList.remove('is-recording');
    document.getElementById('recording-indicator').classList.add('hidden');
}

function setupStudy() {
    document.getElementById('btn-convert-pdf').addEventListener('click', convertPdf);
}

async function convertPdf() {
    const btn = document.getElementById('btn-convert-pdf');
    const file = document.getElementById('pdf-file').files[0];
    const pages = document.getElementById('max-pages').value;
    const lang = document.getElementById('language').value;
    if (!file) return toast('Select a PDF', 'warning');

    loading(btn, true);
    hide('study-result');

    try {
        const form = new FormData();
        form.append('pdf', file);
        form.append('language', lang);
        form.append('max_pages', pages);
        const res = await fetch(`${API_BASE}/study/convert`, { method: 'POST', body: form });
        const html = await res.text();
        if (!res.ok) throw new Error(html);
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        show('study-result', `
            <div class="result-head ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg><h3>PDF converted</h3></div>
            <div class="result-body">
                <iframe src="${url}"></iframe>
                <div class="result-actions"><a class="btn primary" href="${url}" download="saksham-material.html">Download HTML</a></div>
            </div>`);
        toast('PDF converted', 'success');
    } catch (e) {
        errResult('study-result', e.message);
        toast(e.message, 'error');
    } finally {
        loading(btn, false);
    }
}

function show(id, html) { const el = document.getElementById(id); el.innerHTML = html; el.classList.remove('hidden'); }
function hide(id) { document.getElementById(id).classList.add('hidden'); }
function showProgress(id, on) { document.getElementById(id).classList.toggle('hidden', !on); }

function errResult(id, msg) {
    show(id, `<div class="result-head err"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg><h3>Error</h3></div><div class="result-body"><p>${esc(msg)}</p></div>`);
}

function loading(btn, on) {
    btn.disabled = on;
    if (on) { btn.dataset.html = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span><span>Working</span>'; }
    else btn.innerHTML = btn.dataset.html || btn.innerHTML;
}

function animateProgress(fillId, textId, steps) {
    const fill = document.getElementById(fillId);
    const text = document.getElementById(textId);
    let i = 0;
    fill.style.width = '0%';
    const timer = setInterval(() => {
        i++;
        fill.style.width = `${Math.min((i / steps.length) * 100, 95)}%`;
        text.textContent = steps[Math.min(i, steps.length - 1)];
        if (i >= steps.length) clearInterval(timer);
    }, 3500);
}

function toast(msg, type) {
    const t = document.createElement('div');
    t.className = `toast ${type || ''}`;
    t.textContent = msg;
    toasts.appendChild(t);
    setTimeout(() => {
        t.style.opacity = '0';
        t.style.transition = 'opacity 0.3s';
        setTimeout(() => t.remove(), 300);
    }, 4500);
}

function esc(s) {
    if (!s) return '';
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
}

init();