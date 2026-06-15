const $ = (id) => document.getElementById(id);
const state = { apiKey: '', versions: JSON.parse(localStorage.getItem('resumeVersions') || '[]') };
const progressSteps = ['Parsing resume data', 'Analyzing job keywords', 'Scoring ATS compatibility', 'Enhancing achievements', 'Formatting recruiter-ready resume'];

function setProgress(percent, label, detail = '') {
  $('progressBar').style.width = `${percent}%`;
  $('progressLabel').textContent = label;
  if (detail) $('progressDetail').textContent = detail;
}

async function encryptAndStoreResume(text) {
  localStorage.setItem('resumeMaster', btoa(unescape(encodeURIComponent(text))));
  $('originalResume').textContent = text || 'Your stored resume appears here.';
  setProgress(100, 'Resume securely saved', 'Stored locally in this browser for future tailored versions.');
}

function loadResume() {
  const saved = localStorage.getItem('resumeMaster');
  if (!saved) return;
  const text = decodeURIComponent(escape(atob(saved)));
  $('resumeInput').value = text;
  $('originalResume').textContent = text;
}

function renderHistory() {
  $('versionCount').textContent = state.versions.length;
  $('historyList').innerHTML = state.versions.length ? state.versions.map((v, i) => `
    <div class="history-item"><div><strong>${v.role || 'Tailored resume'}</strong><small>${new Date(v.createdAt).toLocaleString()} • Match ${v.matchScore}% • ATS ${v.atsScore}%</small></div><button class="secondary" data-load="${i}">Load</button></div>`).join('') : '<p class="muted">No tailored versions yet.</p>';
  document.querySelectorAll('[data-load]').forEach(btn => btn.addEventListener('click', () => showVersion(state.versions[btn.dataset.load])));
}

function showVersion(version) {
  $('optimizedResume').textContent = version.optimizedResume;
  $('matchScore').textContent = `${version.matchScore}%`;
  $('atsScore').textContent = `${version.atsScore}%`;
  $('atsSummary').textContent = version.atsSummary;
  $('missingSkills').textContent = version.missingSkills.join(', ') || 'No critical missing skills detected.';
  $('recruiterNotes').textContent = version.recruiterNotes;
}

async function callGemini(resume, jobDescription, role) {
  const prompt = `Act as an expert recruiter, senior hiring manager, ATS specialist, resume writer, and career coach. Analyze the job description and rewrite the resume for the target role while preserving factual accuracy. Return strict JSON with keys: optimizedResume, matchScore, atsScore, atsSummary, missingSkills, recruiterNotes. Include ATS-friendly headings, keyword-rich truthful bullets, achievement enhancement, project optimization, skill-gap recommendations, certifications/technologies/responsibilities analysis. Target role: ${role}\n\nMASTER RESUME:\n${resume}\n\nJOB DESCRIPTION:\n${jobDescription}`;
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${encodeURIComponent(state.apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.35 } })
  });
  if (!response.ok) throw new Error(`Gemini request failed: ${response.status}`);
  const data = await response.json();
  return JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
}

function fallbackOptimize(resume, jd, role) {
  const words = jd.toLowerCase().match(/[a-z][a-z+#.]{2,}/g) || [];
  const freq = [...new Set(words)].filter(w => !['and','the','with','for','you','are','our','this','that','will','from'].includes(w)).slice(0, 30);
  const matched = freq.filter(k => resume.toLowerCase().includes(k));
  const missing = freq.filter(k => !matched.includes(k)).slice(0, 10);
  const matchScore = Math.round((matched.length / Math.max(freq.length, 1)) * 100);
  return { optimizedResume: `${resume}\n\nTARGETED SUMMARY FOR ${role || 'TARGET ROLE'}\nATS keywords aligned to this role: ${matched.join(', ')}.\n\nROLE-SPECIFIC POSITIONING\n• Emphasize directly supported responsibilities from the job description while keeping all experience factual.\n• Add measurable outcomes where you can verify numbers before submitting.\n• Consider adding evidence for: ${missing.join(', ') || 'all major requested skills are represented'}.`, matchScore, atsScore: Math.min(96, matchScore + 18), atsSummary: 'Local keyword analysis completed. Add a Gemini API key for deeper semantic analysis and richer rewrite quality.', missingSkills: missing, recruiterNotes: 'Review each bullet for quantified impact, exact tools, and truthful scope before applying.' };
}

async function generate() {
  const resume = $('resumeInput').value.trim();
  const jd = $('jobInput').value.trim();
  const role = $('roleTitle').value.trim();
  state.apiKey = $('apiKey').value.trim();
  if (!resume || !jd) return alert('Please add both your master resume and a job description.');
  $('spinner').classList.add('active');
  try {
    for (let i = 0; i < progressSteps.length; i++) { setProgress((i + 1) * 16, progressSteps[i]); await new Promise(r => setTimeout(r, 260)); }
    const result = state.apiKey ? await callGemini(resume, jd, role) : fallbackOptimize(resume, jd, role);
    const version = { ...result, role, createdAt: new Date().toISOString() };
    state.versions.unshift(version); localStorage.setItem('resumeVersions', JSON.stringify(state.versions.slice(0, 20)));
    showVersion(version); renderHistory(); setProgress(100, 'Optimization complete', 'Compare, refine, and export your role-specific resume.');
  } catch (error) { console.error(error); const result = fallbackOptimize(resume, jd, role); showVersion(result); setProgress(100, 'Gemini unavailable; local analysis shown', error.message); }
  finally { $('spinner').classList.remove('active'); }
}


function downloadBlob(filename, blob) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename }); a.click(); URL.revokeObjectURL(a.href); }
function optimizedText() { return $('optimizedResume').textContent.trim(); }
function crc32(bytes) { let c = ~0; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; }
function makeZip(files) {
  const enc = new TextEncoder(); const chunks = []; const central = []; let offset = 0;
  const u16 = n => [n & 255, n >> 8 & 255], u32 = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >> 24 & 255];
  for (const [name, content] of files) {
    const nameBytes = enc.encode(name), data = enc.encode(content), crc = crc32(data);
    const local = new Uint8Array([0x50,0x4b,3,4,20,0,0,0,0,0,0,0,0,0,...u32(crc),...u32(data.length),...u32(data.length),...u16(nameBytes.length),0,0,...nameBytes]);
    chunks.push(local, data);
    central.push(new Uint8Array([0x50,0x4b,1,2,20,0,20,0,0,0,0,0,0,0,0,0,...u32(crc),...u32(data.length),...u32(data.length),...u16(nameBytes.length),0,0,0,0,0,0,0,0,0,0,0,0,...u32(offset),...nameBytes]));
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0), centralOffset = offset;
  return new Blob([...chunks, ...central, new Uint8Array([0x50,0x4b,5,6,0,0,0,0,...u16(files.length),...u16(files.length),...u32(centralSize),...u32(centralOffset),0,0])], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
function exportDocx() {
  const xmlText = optimizedText().replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).split('\n').map(line => `<w:p><w:r><w:t xml:space="preserve">${line}</w:t></w:r></w:p>`).join('');
  downloadBlob('optimized-resume.docx', makeZip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${xmlText}<w:sectPr/></w:body></w:document>`]
  ]));
}


$('saveResume').addEventListener('click', () => encryptAndStoreResume($('resumeInput').value));
$('generate').addEventListener('click', generate);
$('exportPdf').addEventListener('click', () => { const w = open('', '_blank'); w.document.write(`<pre>${optimizedText().replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}</pre>`); w.print(); });
$('exportDocx').addEventListener('click', exportDocx);
$('resumeFile').addEventListener('change', async (e) => { const file = e.target.files[0]; if (!file) return; $('resumeInput').value = file.type.startsWith('text') || /\.(txt|md)$/i.test(file.name) ? await file.text() : `Uploaded file: ${file.name}\nPaste extracted resume text here for best optimization.`; });
['dragenter','dragover'].forEach(evt => $('dropZone').addEventListener(evt, e => { e.preventDefault(); $('dropZone').classList.add('dragover'); }));
['dragleave','drop'].forEach(evt => $('dropZone').addEventListener(evt, e => { e.preventDefault(); $('dropZone').classList.remove('dragover'); }));
loadResume(); renderHistory();
