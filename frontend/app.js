const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:8000'
    : 'https://saksham-backend.up.railway.app'; // update after Railway deploy

const languageSelect = document.getElementById('language');
const providerStatus = document.getElementById('provider-status');

// Tabs
const tabButtons = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        tabButtons.forEach(b => b.classList.remove('active'));
        tabContents.forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`${tab}-tab`).classList.add('active');
    });
});

async function checkHealth() {
    try {
        const res = await fetch(`${API_BASE}/health`);
        const data = await res.json();
        const local = data.local_litert?.available ? 'local' : 'cloud';
        providerStatus.textContent = `Inference: ${local}`;
    } catch (e) {
        providerStatus.textContent = 'Backend offline';
    }
}

checkHealth();

function showResult(id, html, type = '') {
    const el = document.getElementById(id);
    el.innerHTML = html;
    el.classList.add('active');
    if (type) el.className = `result active ${type}`;
}

function showProgress(id, text) {
    const el = document.getElementById(id);
    el.textContent = text;
    el.classList.add('active');
}

function hideProgress(id) {
    document.getElementById(id).classList.remove('active');
}

// Video Lectures
const btnDubYoutube = document.getElementById('btn-dub-youtube');
const btnDubUpload = document.getElementById('btn-dub-upload');

btnDubYoutube.addEventListener('click', async () => {
    const url = document.getElementById('youtube-url').value;
    if (!url) return alert('Please enter a YouTube URL');
    const lang = languageSelect.value;
    showProgress('video-progress', 'Downloading and processing video... This may take a few minutes.');
    showResult('video-result', '');

    try {
        const form = new FormData();
        form.append('url', url);
        form.append('language', lang);
        const res = await fetch(`${API_BASE}/video/youtube`, { method: 'POST', body: form });
        const data = await res.json();
        hideProgress('video-progress');
        if (res.ok) {
            showResult('video-result', `
                <p class="success">Video dubbed successfully!</p>
                <p><strong>Original:</strong> ${data.original_text?.substring(0, 200)}...</p>
                <p><strong>Translation:</strong> ${data.translated_text?.substring(0, 200)}...</p>
                <a href="${API_BASE}/video/download/${data.job_id}" download>
                    <button>Download Dubbed Video</button>
                </a>
            `);
        } else {
            showResult('video-result', `<p class="error">Error: ${data.detail}</p>`, 'error');
        }
    } catch (e) {
        hideProgress('video-progress');
        showResult('video-result', `<p class="error">Error: ${e.message}</p>`, 'error');
    }
});

btnDubUpload.addEventListener('click', async () => {
    const fileInput = document.getElementById('video-file');
    if (!fileInput.files[0]) return alert('Please select a video file');
    const lang = languageSelect.value;
    showProgress('video-progress', 'Processing uploaded video...');
    showResult('video-result', '');

    try {
        const form = new FormData();
        form.append('video', fileInput.files[0]);
        form.append('language', lang);
        const res = await fetch(`${API_BASE}/video/upload`, { method: 'POST', body: form });
        const data = await res.json();
        hideProgress('video-progress');
        if (res.ok) {
            showResult('video-result', `
                <p class="success">Video dubbed!</p>
                <a href="${API_BASE}/video/download/${data.job_id}" download>
                    <button>Download Dubbed Video</button>
                </a>
            `);
        } else {
            showResult('video-result', `<p class="error">Error: ${data.detail}</p>`, 'error');
        }
    } catch (e) {
        hideProgress('video-progress');
        showResult('video-result', `<p class="error">Error: ${e.message}</p>`, 'error');
    }
});

// Doubt Solver
const btnAskText = document.getElementById('btn-ask-text');
const btnAskVoice = document.getElementById('btn-ask-voice');
const btnRecord = document.getElementById('btn-record');
let recordedBlob = null;

btnAskText.addEventListener('click', async () => {
    const question = document.getElementById('doubt-text').value;
    if (!question) return alert('Please enter your doubt');
    const lang = languageSelect.value;
    const agentic = document.getElementById('agentic-mode').checked;
    const preferLocal = document.getElementById('prefer-local').checked;

    showResult('doubt-result', '<p>Thinking...</p>');
    try {
        const form = new FormData();
        form.append('question', question);
        form.append('language', lang);
        form.append('agentic', agentic);
        form.append('prefer_local', preferLocal);
        const res = await fetch(`${API_BASE}/doubt/text`, { method: 'POST', body: form });
        const data = await res.json();
        if (res.ok) {
            renderDoubtResult(data);
        } else {
            showResult('doubt-result', `<p class="error">Error: ${data.detail}</p>`, 'error');
        }
    } catch (e) {
        showResult('doubt-result', `<p class="error">Error: ${e.message}</p>`, 'error');
    }
});

function renderDoubtResult(data) {
    const audioHtml = data.audio_base64
        ? `<audio controls src="data:audio/mp3;base64,${data.audio_base64}"></audio>`
        : '';
    showResult('doubt-result', `
        <p class="success">Answer from ${data.provider || 'knowledge base'}</p>
        <p><strong>Question:</strong> ${data.question}</p>
        <p><strong>Answer:</strong> ${data.answer}</p>
        ${audioHtml}
        ${data.sources ? '<p><strong>Sources:</strong> ' + data.sources.map(s => s.source || 'document').join(', ') + '</p>' : ''}
    `);
}

// Voice recording
let mediaRecorder;
let audioChunks = [];

btnRecord.addEventListener('mousedown', startRecording);
btnRecord.addEventListener('mouseup', stopRecording);
btnRecord.addEventListener('touchstart', startRecording);
btnRecord.addEventListener('touchend', stopRecording);

async function startRecording(e) {
    e.preventDefault();
    audioChunks = [];
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = event => audioChunks.push(event.data);
        mediaRecorder.onstop = () => {
            recordedBlob = new Blob(audioChunks, { type: 'audio/webm' });
            btnAskVoice.disabled = false;
        };
        mediaRecorder.start();
        btnRecord.classList.add('recording');
        btnRecord.textContent = '🔴 Recording...';
    } catch (e) {
        alert('Microphone access denied or not available');
    }
}

function stopRecording(e) {
    e.preventDefault();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
        mediaRecorder.stream.getTracks().forEach(track => track.stop());
    }
    btnRecord.classList.remove('recording');
    btnRecord.textContent = '🎤 Hold to Record';
}

btnAskVoice.addEventListener('click', async () => {
    if (!recordedBlob) return;
    const lang = languageSelect.value;
    const agentic = document.getElementById('agentic-mode').checked;
    const preferLocal = document.getElementById('prefer-local').checked;

    showResult('doubt-result', '<p>Processing voice...</p>');
    try {
        const form = new FormData();
        form.append('audio', recordedBlob, 'question.webm');
        form.append('language', lang);
        form.append('agentic', agentic);
        form.append('prefer_local', preferLocal);
        const res = await fetch(`${API_BASE}/doubt/voice`, { method: 'POST', body: form });
        const data = await res.json();
        if (res.ok) {
            renderDoubtResult(data);
        } else {
            showResult('doubt-result', `<p class="error">Error: ${data.detail}</p>`, 'error');
        }
    } catch (e) {
        showResult('doubt-result', `<p class="error">Error: ${e.message}</p>`, 'error');
    }
    btnAskVoice.disabled = true;
});

// Study Material
const btnConvertPdf = document.getElementById('btn-convert-pdf');
const btnIngestPdf = document.getElementById('btn-ingest-pdf');

btnConvertPdf.addEventListener('click', async () => {
    const fileInput = document.getElementById('pdf-file');
    if (!fileInput.files[0]) return alert('Please select a PDF');
    const lang = languageSelect.value;
    const maxPages = document.getElementById('max-pages').value;

    showResult('study-result', '<p>Converting PDF...</p>');
    try {
        const form = new FormData();
        form.append('pdf', fileInput.files[0]);
        form.append('language', lang);
        form.append('max_pages', maxPages);
        const res = await fetch(`${API_BASE}/study/convert`, { method: 'POST', body: form });
        const html = await res.text();
        if (res.ok) {
            const blob = new Blob([html], { type: 'text/html' });
            const url = URL.createObjectURL(blob);
            showResult('study-result', `
                <p class="success">PDF converted!</p>
                <iframe src="${url}"></iframe>
                <a href="${url}" download="saksham-study-material.html">
                    <button>Download HTML</button>
                </a>
            `);
        } else {
            showResult('study-result', `<p class="error">Error: ${html}</p>`, 'error');
        }
    } catch (e) {
        showResult('study-result', `<p class="error">Error: ${e.message}</p>`, 'error');
    }
});

btnIngestPdf.addEventListener('click', async () => {
    const fileInput = document.getElementById('pdf-ingest');
    if (!fileInput.files[0]) return alert('Please select a PDF');

    showResult('study-result', '<p>Ingesting into knowledge base...</p>');
    try {
        const form = new FormData();
        form.append('pdf', fileInput.files[0]);
        const res = await fetch(`${API_BASE}/knowledge/ingest/pdf`, { method: 'POST', body: form });
        const data = await res.json();
        if (res.ok) {
            showResult('study-result', `<p class="success">Ingested ${data.ingested_chunks} chunks from ${data.source}</p>`, 'success');
        } else {
            showResult('study-result', `<p class="error">Error: ${data.detail}</p>`, 'error');
        }
    } catch (e) {
        showResult('study-result', `<p class="error">Error: ${e.message}</p>`, 'error');
    }
});
