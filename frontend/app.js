const API_BASE = window.API_BASE || (
    !location.hostname || location.hostname === 'localhost' || location.hostname === '127.0.0.1'
        ? 'http://localhost:8000'
        : 'https://saksham-api.example.com'
);

const state = {
    backendOnline: false,
    kbReady: false,
    activeTab: 'video',
};

const toasts = document.getElementById('toasts');

function init() {
    setupTheme();
    setupTabs();
    setupVideoInputs();
    setupDoubtMode();
    setupDropzones();
    setupVideo();
    setupDoubt();
    setupStudy();
    setupKnowledge();
    refreshSystem();
}

function setupTheme() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;

    const apply = (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        try { localStorage.setItem('saksham-theme', theme); } catch {}
        btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
        btn.title = theme === 'dark' ? 'Light mode' : 'Dark mode';
        const meta = document.querySelector('meta[name="theme-color"]:not([media])')
            || document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1115' : '#ffffff');
    };

    // Keep in sync if inline bootstrap already set theme
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    apply(current);

    btn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        apply(next);
    });

    // Follow OS only when user has not chosen explicitly
    try {
        if (!localStorage.getItem('saksham-theme')) {
            window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
                if (!localStorage.getItem('saksham-theme')) {
                    apply(e.matches ? 'dark' : 'light');
                }
            });
        }
    } catch {}
}

async function refreshSystem() {
    await checkHealth();
    await checkKnowledge();
    updateFeatureGates();
}

async function checkHealth() {
    try {
        const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error('Health check failed');
        const data = await res.json();
        state.backendOnline = true;
        setStatus(data.local_litert?.available ? 'local' : 'cloud');
    } catch {
        state.backendOnline = false;
        setStatus('offline');
    }
}

async function checkKnowledge() {
    const label = document.getElementById('kb-status-label');
    const el = document.getElementById('kb-status');
    if (!state.backendOnline) {
        state.kbReady = false;
        el.className = 'kb-status error';
        label.textContent = 'Backend offline. Start the API to check documents.';
        return;
    }
    try {
        const res = await fetch(`${API_BASE}/knowledge/status`, { signal: AbortSignal.timeout(15000) });
        const data = await res.json();
        state.kbReady = Boolean(data.ready || data.has_documents);
        if (state.kbReady) {
            el.className = 'kb-status ready';
            label.textContent = 'Reference documents indexed';
        } else {
            el.className = 'kb-status empty';
            label.textContent = 'No reference documents. Upload a PDF to enable doubts.';
        }
    } catch {
        state.kbReady = false;
        el.className = 'kb-status error';
        label.textContent = 'Could not verify knowledge base.';
    }
}

function setStatus(mode) {
    const el = document.getElementById('status');
    const label = el.querySelector('.status-label');
    if (mode === 'local') {
        el.className = 'status online';
        label.textContent = 'On-device';
    } else if (mode === 'cloud') {
        el.className = 'status online';
        label.textContent = 'Online';
    } else {
        el.className = 'status offline';
        label.textContent = 'Offline';
    }
}

function updateFeatureGates() {
    updateVideoGate();
    updateDoubtGate();
    updateStudyGate();
}

function showGate(id, message, kind = 'warning', actions = []) {
    const el = document.getElementById(id);
    if (!message) {
        el.className = 'gate hidden';
        el.innerHTML = '';
        return;
    }
    el.className = `gate ${kind === 'error' ? 'error' : ''}`;
    const actionsHtml = actions.length
        ? `<div class="gate-actions">${actions.map((a, i) =>
            `<button type="button" class="btn ghost" data-gate-action="${i}">${esc(a.label)}</button>`
        ).join('')}</div>`
        : '';
    el.innerHTML = `<div>${esc(message)}</div>${actionsHtml}`;
    el.querySelectorAll('[data-gate-action]').forEach(btn => {
        btn.addEventListener('click', () => actions[Number(btn.dataset.gateAction)].onClick());
    });
}

function updateVideoGate() {
    if (!state.backendOnline) {
        showGate('video-gate', `API is offline at ${API_BASE}. Start the backend, then retry.`, 'error', [
            { label: 'Retry connection', onClick: () => refreshSystem() },
        ]);
        document.getElementById('btn-process-video').disabled = true;
        return;
    }
    showGate('video-gate', '');
    document.getElementById('btn-process-video').disabled = false;
}

function updateDoubtGate() {
    const workspace = document.getElementById('doubt-workspace');
    const mic = document.getElementById('btn-record');
    const ask = document.getElementById('btn-ask-text');
    const textarea = document.getElementById('doubt-question');

    if (!state.backendOnline) {
        showGate('doubt-gate', `API is offline at ${API_BASE}. Start the backend to use doubts.`, 'error', [
            { label: 'Retry connection', onClick: () => refreshSystem() },
        ]);
        workspace.classList.add('is-locked');
        mic.disabled = true;
        ask.disabled = true;
        textarea.disabled = true;
        return;
    }

    if (!state.kbReady) {
        showGate(
            'doubt-gate',
            'Reference documents are required before asking doubts. Upload and index a PDF above.',
            'warning',
            [
                { label: 'Refresh status', onClick: () => refreshSystem() },
            ],
        );
        workspace.classList.add('is-locked');
        mic.disabled = true;
        ask.disabled = true;
        textarea.disabled = true;
        return;
    }

    showGate('doubt-gate', '');
    workspace.classList.remove('is-locked');
    mic.disabled = false;
    ask.disabled = false;
    textarea.disabled = false;
}

function updateStudyGate() {
    if (!state.backendOnline) {
        showGate('study-gate', `API is offline at ${API_BASE}. Start the backend, then retry.`, 'error', [
            { label: 'Retry connection', onClick: () => refreshSystem() },
        ]);
        document.getElementById('btn-convert-pdf').disabled = true;
        return;
    }
    showGate('study-gate', '');
    document.getElementById('btn-convert-pdf').disabled = false;
}

function setupTabs() {
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            state.activeTab = tab;
            document.querySelectorAll('.nav-item').forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-selected', 'false');
            });
            document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            btn.setAttribute('aria-selected', 'true');
            document.getElementById(`${tab}-tab`).classList.add('active');
            updateFeatureGates();
            if (tab === 'doubt') checkKnowledge().then(updateDoubtGate);
        });
    });
}

function setupVideoInputs() {
    document.querySelectorAll('[data-video-input]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('[data-video-input]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const type = btn.dataset.videoInput;
            document.getElementById('youtube-input').classList.toggle('hidden', type !== 'youtube');
            document.getElementById('upload-input').classList.toggle('hidden', type !== 'upload');
        });
    });
}

function setupDoubtMode() {
    document.querySelectorAll('[data-doubt-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('[data-doubt-mode]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const mode = btn.dataset.doubtMode;
            document.getElementById('doubt-voice').classList.toggle('hidden', mode !== 'voice');
            document.getElementById('doubt-text').classList.toggle('hidden', mode !== 'text');
        });
    });
}

function setupDropzones() {
    dz('video-dropzone', 'video-file', 'video-file-name');
    dz('pdf-dropzone', 'pdf-file', 'pdf-file-name');
    dz('kb-dropzone', 'kb-file', 'kb-file-name');
}

function dz(zoneId, inputId, nameId) {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    const name = document.getElementById(nameId);
    if (!zone || !input) return;
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('dragover', e => {
        e.preventDefault();
        zone.classList.add('dragover');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', e => {
        e.preventDefault();
        zone.classList.remove('dragover');
        if (e.dataTransfer.files.length) {
            input.files = e.dataTransfer.files;
            name.textContent = input.files[0].name;
        }
    });
    input.addEventListener('change', () => {
        if (input.files.length) name.textContent = input.files[0].name;
    });
}

function setupVideo() {
    document.getElementById('btn-process-video').addEventListener('click', processVideo);
}

function validateVideoInput() {
    if (!state.backendOnline) {
        toast('Backend is offline. Start the API first.', 'error');
        return null;
    }
    const inputType = document.querySelector('[data-video-input].active').dataset.videoInput;
    const lang = document.getElementById('language').value;
    const url = document.getElementById('youtube-url').value.trim();
    const file = document.getElementById('video-file').files[0];

    if (!lang) {
        toast('Select a language.', 'warning');
        return null;
    }
    if (inputType === 'youtube') {
        if (!url) {
            toast('Enter a YouTube URL.', 'warning');
            return null;
        }
        if (!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)) {
            toast('URL must be a YouTube link.', 'warning');
            return null;
        }
    } else if (!file) {
        toast('Choose a video file to upload.', 'warning');
        return null;
    }

    return { inputType, lang, url, file };
}

async function processVideo() {
    const valid = validateVideoInput();
    if (!valid) return;

    const btn = document.getElementById('btn-process-video');
    const jobId = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    const form = new FormData();
    form.append('language', valid.lang);
    form.append('job_id', jobId);
    if (valid.inputType === 'youtube') form.append('url', valid.url);
    else form.append('video', valid.file);

    loading(btn, true);
    showProgress('video-progress', true);
    const fill = document.getElementById('video-progress-fill');
    const text = document.getElementById('video-progress-text');
    fill.style.width = '5%';
    text.textContent = 'Starting';
    hide('video-result');

    const stageLabels = {
        preparing: ['Preparing video', 10],
        downloading: ['Downloading video', 15],
        extracting_audio: ['Extracting audio', 25],
        transcribing: ['Transcribing speech', 40],
        translating: ['Translating segments', 60],
        generating_speech: ['Generating dubbed audio', 80],
        merging_video: ['Merging final video', 92],
    };

    let pollTimer = setInterval(async () => {
        try {
            const res = await fetch(`${API_BASE}/video/progress/${jobId}`, { signal: AbortSignal.timeout(3000) });
            if (!res.ok) return;
            const data = await res.json();
            const info = stageLabels[data.stage];
            if (info) {
                text.textContent = info[0];
                fill.style.width = `${info[1]}%`;
            }
        } catch {}
    }, 1200);

    try {
        const endpoint = valid.inputType === 'youtube' ? '/video/youtube' : '/video/upload';
        const res = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(formatDetail(data.detail) || 'Dubbing failed');
        fill.style.width = '100%';
        text.textContent = 'Done';
        const original = clip(data.original_text, 200);
        const translated = cleanReasoningText(data.translated_text);
        const streamUrl = `${API_BASE}/video/stream/${encodeURIComponent(data.job_id)}`;
        const downloadUrl = `${API_BASE}/video/download/${encodeURIComponent(data.job_id)}`;
        show('video-result', `
            <div class="result-head ok">Done</div>
            <div class="result-body">
                <video class="video-preview" controls preload="metadata" playsinline src="${esc(streamUrl)}">
                    Your browser does not support video playback.
                </video>
                ${original ? `<p><strong>Original</strong><br>${esc(original)}</p>` : ''}
                ${translated ? `
                    <details class="translation-details">
                        <summary>Show entire translation</summary>
                        <p class="translation-text">${esc(translated)}</p>
                    </details>` : ''}
                <div class="result-actions">
                    <a class="btn primary" href="${esc(downloadUrl)}" download>Download dubbed video</a>
                </div>
            </div>`);
        toast('Video ready', 'success');
    } catch (e) {
        errResult('video-result', e.message);
        toast(e.message, 'error');
    } finally {
        clearInterval(pollTimer);
        loading(btn, false);
        showProgress('video-progress', false);
    }
}

function setupDoubt() {
    const mic = document.getElementById('btn-record');
    const area = document.querySelector('.mic-area');

    const press = (e) => {
        if (e) e.preventDefault();
        if (mic.disabled) return;
        startRec();
    };
    const release = (e) => {
        if (e) e.preventDefault();
        stopRec();
    };

    mic.addEventListener('mousedown', press);
    mic.addEventListener('mouseup', release);
    mic.addEventListener('mouseleave', () => {
        if (mic.classList.contains('is-recording')) release();
    });
    mic.addEventListener('touchstart', press, { passive: false });
    mic.addEventListener('touchend', release, { passive: false });
    mic.addEventListener('touchcancel', release, { passive: false });

    document.getElementById('btn-ask-text').addEventListener('click', askDoubtText);
    document.getElementById('doubt-question').addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') askDoubtText();
    });

    // keep area reference for class toggles
    mic._area = area;
}

function requireDoubtReady() {
    if (!state.backendOnline) {
        toast('Backend is offline.', 'error');
        return false;
    }
    if (!state.kbReady) {
        toast('Upload and index a reference PDF first.', 'warning');
        updateDoubtGate();
        return false;
    }
    return true;
}

async function askDoubtText() {
    if (!requireDoubtReady()) return;
    const btn = document.getElementById('btn-ask-text');
    const question = document.getElementById('doubt-question').value.trim();
    const lang = document.getElementById('language').value;
    if (!question) {
        toast('Enter a question.', 'warning');
        return;
    }

    loading(btn, true);
    hide('doubt-result');
    try {
        const form = new FormData();
        form.append('question', question);
        form.append('language', lang);
        const res = await fetch(`${API_BASE}/doubt/text`, { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(formatDetail(data.detail) || 'Request failed');
        renderDoubtResult(data, question);
        toast('Answer ready', 'success');
    } catch (e) {
        errResult('doubt-result', e.message);
        toast(e.message, 'error');
    } finally {
        loading(btn, false);
    }
}

async function askDoubt(blob) {
    if (!requireDoubtReady()) return;
    const mic = document.getElementById('btn-record');
    const hint = document.getElementById('mic-hint');
    const lang = document.getElementById('language').value;

    if (!blob || blob.size < 200) {
        toast('Recording too short. Hold the mic and speak.', 'warning');
        return;
    }

    mic.disabled = true;
    hint.textContent = 'Processing';
    hide('doubt-result');

    try {
        const form = new FormData();
        form.append('audio', blob, 'question.webm');
        form.append('language', lang);
        const res = await fetch(`${API_BASE}/doubt/voice`, { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(formatDetail(data.detail) || 'Request failed');
        renderDoubtResult(data);
        toast('Answer ready', 'success');
    } catch (e) {
        errResult('doubt-result', e.message);
        toast(e.message, 'error');
    } finally {
        mic.disabled = !state.kbReady || !state.backendOnline;
        hint.textContent = 'Hold to speak';
    }
}

function renderDoubtResult(data, fallbackQuestion) {
    const question = data.question || fallbackQuestion;
    const audio = data.audio_base64
        ? `<audio controls autoplay src="data:audio/mp3;base64,${data.audio_base64}"></audio>`
        : '';
    const sources = data.sources?.length
        ? `<div class="sources"><h4>Sources</h4>${data.sources.map(s =>
            `<div class="source-item">${esc(clip((s.text || s).toString(), 160))}</div>`
        ).join('')}</div>`
        : '';
    show('doubt-result', `
        <div class="result-head ok">Answer</div>
        <div class="result-body">
            ${question ? `<p><strong>Question</strong><br>${esc(question)}</p>` : ''}
            <p><strong>Answer</strong><br>${esc(data.answer || '')}</p>
            ${audio}${sources}
        </div>`);
}

let mediaRecorder = null;
let audioChunks = [];
let recording = false;

async function startRec() {
    if (recording || !requireDoubtReady()) return;
    audioChunks = [];
    const mic = document.getElementById('btn-record');
    const area = document.querySelector('.mic-area');
    const hint = document.getElementById('mic-hint');
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (ev) => {
            if (ev.data.size) audioChunks.push(ev.data);
        };
        mediaRecorder.onstop = () => {
            const blob = new Blob(audioChunks, { type: 'audio/webm' });
            stream.getTracks().forEach(t => t.stop());
            recording = false;
            mic.classList.remove('is-recording');
            area.classList.remove('is-recording');
            askDoubt(blob);
        };
        mediaRecorder.start();
        recording = true;
        mic.classList.add('is-recording');
        area.classList.add('is-recording');
        hint.textContent = 'Listening. Release to send.';
    } catch {
        toast('Microphone permission denied.', 'error');
    }
}

function stopRec() {
    const mic = document.getElementById('btn-record');
    const area = document.querySelector('.mic-area');
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
    }
    recording = false;
    mic.classList.remove('is-recording');
    area.classList.remove('is-recording');
}

function setupStudy() {
    document.getElementById('btn-convert-pdf').addEventListener('click', convertPdf);
}

function validateStudyInput() {
    if (!state.backendOnline) {
        toast('Backend is offline. Start the API first.', 'error');
        return null;
    }
    const file = document.getElementById('pdf-file').files[0];
    const pages = Number(document.getElementById('max-pages').value);
    const lang = document.getElementById('language').value;
    if (!file) {
        toast('Select a PDF.', 'warning');
        return null;
    }
    if (!file.name.toLowerCase().endsWith('.pdf')) {
        toast('File must be a PDF.', 'warning');
        return null;
    }
    if (!Number.isFinite(pages) || pages < 1 || pages > 5) {
        toast('Pages must be between 1 and 5.', 'warning');
        return null;
    }
    return { file, pages, lang };
}

async function convertPdf() {
    const valid = validateStudyInput();
    if (!valid) return;

    const btn = document.getElementById('btn-convert-pdf');
    loading(btn, true);
    hide('study-result');

    try {
        const form = new FormData();
        form.append('pdf', valid.file);
        form.append('language', valid.lang);
        form.append('max_pages', String(valid.pages));
        const res = await fetch(`${API_BASE}/study/convert`, { method: 'POST', body: form });
        const html = await res.text();
        if (!res.ok) throw new Error(clip(html, 180) || 'Conversion failed');
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        show('study-result', `
            <div class="result-head ok">Converted</div>
            <div class="result-body">
                <iframe src="${url}" title="Study material"></iframe>
                <div class="result-actions">
                    <a class="btn primary" href="${url}" download="saksham-material.html">Download HTML</a>
                </div>
            </div>`);
        toast('PDF converted', 'success');
    } catch (e) {
        errResult('study-result', e.message);
        toast(e.message, 'error');
    } finally {
        loading(btn, false);
    }
}

function setupKnowledge() {
    document.getElementById('btn-ingest-kb').addEventListener('click', ingestKnowledge);
}

async function ingestKnowledge() {
    if (!state.backendOnline) {
        toast('Backend is offline.', 'error');
        return;
    }
    const btn = document.getElementById('btn-ingest-kb');
    const file = document.getElementById('kb-file').files[0];
    if (!file) {
        toast('Select a PDF to index.', 'warning');
        return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf')) {
        toast('File must be a PDF.', 'warning');
        return;
    }

    loading(btn, true);
    try {
        const form = new FormData();
        form.append('pdf', file);
        form.append('replace_existing', 'true');
        const res = await fetch(`${API_BASE}/knowledge/ingest/pdf`, { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(formatDetail(data.detail) || 'Indexing failed');
        state.kbReady = true;
        const cleared = data.cleared_chunks ? `Replaced ${data.cleared_chunks} old chunks. ` : '';
        toast(`${cleared}Indexed ${data.ingested_chunks} chunks`, 'success');
        await checkKnowledge();
        updateDoubtGate();
    } catch (e) {
        toast(e.message, 'error');
    } finally {
        loading(btn, false);
    }
}

function show(id, html) {
    const el = document.getElementById(id);
    el.innerHTML = html;
    el.classList.remove('hidden');
}

function hide(id) {
    document.getElementById(id).classList.add('hidden');
}

function showProgress(id, on) {
    document.getElementById(id).classList.toggle('hidden', !on);
}

function errResult(id, msg) {
    show(id, `
        <div class="result-head err">Error</div>
        <div class="result-body"><p>${esc(msg)}</p></div>`);
}

function loading(btn, on) {
    btn.disabled = on;
    if (on) {
        btn.dataset.html = btn.innerHTML;
        btn.innerHTML = '<span class="spinner"></span><span>Working</span>';
    } else {
        btn.innerHTML = btn.dataset.html || btn.innerHTML;
        // re-apply feature locks after loading ends
        updateFeatureGates();
    }
}

function formatDetail(detail) {
    if (!detail) return '';
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) return detail.map(d => d.msg || JSON.stringify(d)).join('; ');
    return String(detail);
}

function clip(s, n) {
    if (!s) return '';
    const t = cleanReasoningText(s);
    return t.length > n ? `${t.slice(0, n)}...` : t;
}

function cleanReasoningText(s) {
    let text = s == null ? '' : String(s);
    for (const tag of ['thought', 'though', 'think', 'analysis']) {
        text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '');
        text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'gi'), '');
        text = text.replace(new RegExp(`<\\/?${tag}\\s*>`, 'gi'), '');
    }
    return text.trim();
}

function toast(msg, type) {
    const t = document.createElement('div');
    t.className = `toast ${type || ''}`;
    t.textContent = msg;
    toasts.appendChild(t);
    setTimeout(() => {
        t.style.opacity = '0';
        t.style.transition = 'opacity 0.25s';
        setTimeout(() => t.remove(), 250);
    }, 4200);
}

function esc(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.textContent = cleanReasoningText(s);
    return d.innerHTML;
}

init();
