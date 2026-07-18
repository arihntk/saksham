const API_BASE = window.API_BASE || (
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:8000'
        : 'https://saksham-api.example.com'
);

// DOM Elements
const languageSelect = document.getElementById('language');
const providerStatus = document.getElementById('provider-status');
const tabButtons = document.querySelectorAll('.tab-button');
const tabPanels = document.querySelectorAll('.tab-panel');
const toastContainer = document.getElementById('toast-container');

// State
let mediaRecorder = null;
let audioChunks = [];
let recordedBlob = null;

// Initialize
function init() {
    checkHealth();
    setupTabs();
    setupVideoInputs();
    setupDropzones();
    setupDoubtSolver();
    setupStudyMaterial();
    setupVideoProcessing();
}

// Health check
async function checkHealth() {
    try {
        const res = await fetch(`${API_BASE}/health`);
        const data = await res.json();
        const isLocal = data.local_litert?.available;
        updateStatus(true, isLocal ? 'On-device ready' : 'Cloud ready');
    } catch (e) {
        updateStatus(false, 'Backend offline');
        showToast('Cannot connect to backend. Check API_BASE in config.js.', 'error');
    }
}

function updateStatus(online, text) {
    providerStatus.className = 'status-badge' + (online ? ' online' : ' offline');
    providerStatus.querySelector('.status-text').textContent = text;
}

// Tabs
function setupTabs() {
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            tabButtons.forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-selected', 'false');
            });
            tabPanels.forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            btn.setAttribute('aria-selected', 'true');
            document.getElementById(`${tab}-tab`).classList.add('active');
        });
    });
}

// Video input tabs
function setupVideoInputs() {
    const inputTabs = document.querySelectorAll('.input-tab');
    inputTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            inputTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const inputType = tab.dataset.videoInput;
            document.getElementById('youtube-input').classList.toggle('hidden', inputType !== 'youtube');
            document.getElementById('upload-input').classList.toggle('hidden', inputType !== 'upload');
        });
    });
}

// Dropzones
function setupDropzones() {
    setupDropzone('video-dropzone', 'video-file', 'video-file-name');
    setupDropzone('pdf-dropzone', 'pdf-file', 'pdf-file-name');
}

function setupDropzone(dropzoneId, inputId, fileNameId) {
    const dropzone = document.getElementById(dropzoneId);
    const input = document.getElementById(inputId);
    const fileNameEl = document.getElementById(fileNameId);

    if (!dropzone || !input) return;

    dropzone.addEventListener('click', () => input.click());

    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        const files = e.dataTransfer.files;
        if (files.length) {
            input.files = files;
            updateFileName(fileNameEl, files[0].name);
        }
    });

    input.addEventListener('change', () => {
        if (input.files.length) {
            updateFileName(fileNameEl, input.files[0].name);
        }
    });
}

function updateFileName(el, name) {
    if (el) el.textContent = `Selected: ${name}`;
}

// Video processing
function setupVideoProcessing() {
    const btn = document.getElementById('btn-process-video');
    btn.addEventListener('click', () => processVideo(btn));
}

async function processVideo(btn) {
    const inputType = document.querySelector('.input-tab.active').dataset.videoInput;
    const url = document.getElementById('youtube-url').value;
    const fileInput = document.getElementById('video-file');
    const lang = languageSelect.value;

    let formData = new FormData();
    formData.append('language', lang);

    if (inputType === 'youtube') {
        if (!url) return showToast('Please enter a YouTube URL', 'error');
        formData.append('url', url);
    } else {
        if (!fileInput.files[0]) return showToast('Please upload a video file', 'error');
        formData.append('video', fileInput.files[0]);
    }

    setLoading(btn, true);
    showProgress('video-progress', true);
    simulateProgress('video-progress-fill', 'video-progress-text', [
        'Preparing video...',
        'Extracting audio...',
        'Transcribing speech...',
        'Translating with Gemma 4...',
        'Generating regional voice...',
        'Merging dubbed video...',
    ]);
    hideResult('video-result');

    try {
        const endpoint = inputType === 'youtube' ? '/video/youtube' : '/video/upload';
        const res = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', body: formData });
        const data = await res.json();

        if (!res.ok) throw new Error(data.detail || 'Video processing failed');

        showResult('video-result', `
            <div class="result-header success">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>
                <h4>Video dubbed successfully</h4>
            </div>
            <div class="result-body">
                <p><strong>Original:</strong> ${escapeHtml(data.original_text?.substring(0, 200))}${data.original_text?.length > 200 ? '...' : ''}</p>
                <p><strong>Translation:</strong> ${escapeHtml(data.translated_text?.substring(0, 200))}${data.translated_text?.length > 200 ? '...' : ''}</p>
                <div class="result-actions">
                    <a href="${API_BASE}/video/download/${data.job_id}" download class="btn btn-primary">
                        <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
                        <span>Download Dubbed Video</span>
                    </a>
                </div>
            </div>
        `);
        showToast('Video dubbed successfully!', 'success');
    } catch (e) {
        showError('video-result', e.message);
        showToast(e.message, 'error');
    } finally {
        setLoading(btn, false);
        showProgress('video-progress', false);
    }
}

// Doubt solver
function setupDoubtSolver() {
    const btnAsk = document.getElementById('btn-ask-text');
    const btnRecord = document.getElementById('btn-record');

    btnAsk.addEventListener('click', () => askDoubt());

    // Voice recording
    btnRecord.addEventListener('mousedown', startRecording);
    btnRecord.addEventListener('mouseup', stopRecording);
    btnRecord.addEventListener('mouseleave', stopRecording);
    btnRecord.addEventListener('touchstart', (e) => { e.preventDefault(); startRecording(e); });
    btnRecord.addEventListener('touchend', (e) => { e.preventDefault(); stopRecording(e); });
}

async function askDoubt(audioBlob = null) {
    const questionEl = document.getElementById('doubt-text');
    const question = audioBlob ? '' : questionEl.value.trim();
    const lang = languageSelect.value;
    const agentic = document.getElementById('agentic-mode').checked;
    const preferLocal = document.getElementById('prefer-local').checked;

    if (!audioBlob && !question) {
        return showToast('Please enter or speak your doubt', 'warning');
    }

    const btn = document.getElementById('btn-ask-text');
    setLoading(btn, true);
    hideResult('doubt-result');

    try {
        const formData = new FormData();
        formData.append('language', lang);
        formData.append('agentic', agentic);
        formData.append('prefer_local', preferLocal);

        let endpoint = '/doubt/text';
        if (audioBlob) {
            formData.append('audio', audioBlob, 'question.webm');
            endpoint = '/doubt/voice';
        } else {
            formData.append('question', question);
        }

        const res = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', body: formData });
        const data = await res.json();

        if (!res.ok) throw new Error(data.detail || 'Failed to get answer');

        renderDoubtResult(data);
        showToast('Answer ready', 'success');
    } catch (e) {
        showError('doubt-result', e.message);
        showToast(e.message, 'error');
    } finally {
        setLoading(btn, false);
    }
}

function renderDoubtResult(data) {
    const audioHtml = data.audio_base64
        ? `<audio controls class="result-audio" src="data:audio/mp3;base64,${data.audio_base64}"></audio>`
        : '';

    const sourcesHtml = data.sources?.length
        ? `<div class="sources-list">
            <h5>Sources from knowledge base</h5>
            ${data.sources.map(s => `<div class="source-item">${escapeHtml(s.text?.substring(0, 180))}${s.text?.length > 180 ? '...' : ''}</div>`).join('')}
           </div>`
        : '';

    showResult('doubt-result', `
        <div class="result-header success">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
            <h4>Answer from ${data.provider || 'knowledge base'}</h4>
        </div>
        <div class="result-body">
            ${data.question ? `<p><strong>Question:</strong> ${escapeHtml(data.question)}</p>` : ''}
            <p><strong>Answer:</strong> ${escapeHtml(data.answer)}</p>
            ${audioHtml}
            ${sourcesHtml}
        </div>
    `);
}

async function startRecording(e) {
    if (e) e.preventDefault();
    audioChunks = [];

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = event => {
            if (event.data.size > 0) audioChunks.push(event.data);
        };
        mediaRecorder.onstop = () => {
            recordedBlob = new Blob(audioChunks, { type: 'audio/webm' });
            stream.getTracks().forEach(track => track.stop());
            askDoubt(recordedBlob);
        };
        mediaRecorder.start();

        const btn = document.getElementById('btn-record');
        btn.classList.add('btn-recording');
        document.getElementById('recording-indicator').classList.remove('hidden');
    } catch (e) {
        showToast('Microphone access denied or not available', 'error');
    }
}

function stopRecording(e) {
    if (e) e.preventDefault();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
    }
    const btn = document.getElementById('btn-record');
    btn.classList.remove('btn-recording');
    document.getElementById('recording-indicator').classList.add('hidden');
}

// Study material
function setupStudyMaterial() {
    const btnConvert = document.getElementById('btn-convert-pdf');
    btnConvert.addEventListener('click', () => convertPdf(btnConvert));
}

async function convertPdf(btn) {
    const fileInput = document.getElementById('pdf-file');
    const maxPages = document.getElementById('max-pages').value;
    const lang = languageSelect.value;

    if (!fileInput.files[0]) return showToast('Please select a PDF', 'warning');

    setLoading(btn, true);
    hideResult('study-result');

    try {
        const formData = new FormData();
        formData.append('pdf', fileInput.files[0]);
        formData.append('language', lang);
        formData.append('max_pages', maxPages);

        const res = await fetch(`${API_BASE}/study/convert`, { method: 'POST', body: formData });
        const html = await res.text();

        if (!res.ok) throw new Error(html);

        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);

        showResult('study-result', `
            <div class="result-header success">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg>
                <h4>PDF converted to hybrid reference</h4>
            </div>
            <div class="result-body">
                <iframe class="result-iframe" src="${url}"></iframe>
                <div class="result-actions">
                    <a href="${url}" download="saksham-study-material.html" class="btn btn-primary">
                        <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
                        <span>Download HTML</span>
                    </a>
                </div>
            </div>
        `);
        showToast('PDF converted successfully', 'success');
    } catch (e) {
        showError('study-result', e.message);
        showToast(e.message, 'error');
    } finally {
        setLoading(btn, false);
    }
}

// UI Helpers
function showResult(id, html) {
    const el = document.getElementById(id);
    el.innerHTML = html;
    el.classList.remove('hidden');
}

function hideResult(id) {
    document.getElementById(id).classList.add('hidden');
}

function showError(id, message) {
    showResult(id, `
        <div class="result-header error">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/></svg>
            <h4>Error</h4>
        </div>
        <div class="result-body">
            <p>${escapeHtml(message)}</p>
        </div>
    `);
}

function setLoading(btn, loading) {
    btn.disabled = loading;
    if (loading) {
        const originalText = btn.dataset.originalText || btn.innerHTML;
        btn.dataset.originalText = originalText;
        btn.innerHTML = `<span class="btn-spinner"></span><span>Processing...</span>`;
    } else {
        btn.innerHTML = btn.dataset.originalText || btn.innerHTML;
    }
}

function showProgress(id, show) {
    document.getElementById(id).classList.toggle('hidden', !show);
}

function simulateProgress(fillId, textId, steps) {
    const fill = document.getElementById(fillId);
    const text = document.getElementById(textId);
    let step = 0;

    fill.style.width = '0%';

    const interval = setInterval(() => {
        step++;
        const progress = Math.min((step / steps.length) * 100, 95);
        fill.style.width = `${progress}%`;
        if (step <= steps.length) {
            text.textContent = steps[step - 1] || steps[steps.length - 1];
        }
        if (step >= steps.length) clearInterval(interval);
    }, 3500);
}

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 5000);
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Start
init();
