import JSZip from 'jszip';
import type { BackupPayload, ShareExportOptions, VaultFile, VaultFolder } from '../types/vault';
import { createId, detectFileKind, formatBytes, sanitizeFilename, sanitizeSlug } from './format';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode file data.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('File read error.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const parts = dataUrl.split(',');
  if (parts.length < 2) return new Blob([], { type: fallbackMime });
  const header = parts[0];
  const base64 = parts[1];
  const match = header.match(/data:([^;]+);/);
  const mime = match ? match[1] : fallbackMime;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function escapeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Generates a single self-contained offline HTML gallery containing ONLY
 * the selected folders, photos, videos, and text files. Zero internet required.
 */
export async function buildStandaloneHtmlBlob(
  folders: VaultFolder[],
  files: VaultFile[],
  options: ShareExportOptions,
  onProgress?: (percent: number, label: string) => void
): Promise<{ blob: Blob; filename: string }> {
  const folderIdSet = new Set(folders.map((f) => f.id));
  const serializedFolders = folders.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId && folderIdSet.has(f.parentId) ? f.parentId : null,
  }));

  const serializedFiles: Array<{
    id: string;
    name: string;
    folderId: string | null;
    kind: string;
    mimeType: string;
    size: number;
    createdAt: number;
    dataUrl?: string;
    textContent?: string;
    preview?: string;
  }> = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(
      Math.round(((i + 0.2) / Math.max(files.length, 1)) * 90),
      `Packing ${file.name} (${i + 1}/${files.length})`
    );
    const parentId = file.folderId && folderIdSet.has(file.folderId) ? file.folderId : null;
    if (file.kind === 'text') {
      const textContent = await file.blob.text();
      serializedFiles.push({
        id: file.id,
        name: file.name,
        folderId: parentId,
        kind: file.kind,
        mimeType: file.mimeType || 'text/plain',
        size: file.size,
        createdAt: file.createdAt,
        textContent,
        preview: textContent.slice(0, 260),
      });
    } else {
      const dataUrl = await blobToDataUrl(file.blob);
      serializedFiles.push({
        id: file.id,
        name: file.name,
        folderId: parentId,
        kind: file.kind,
        mimeType: file.mimeType || 'application/octet-stream',
        size: file.size,
        createdAt: file.createdAt,
        dataUrl,
      });
    }
  }

  onProgress?.(95, 'Building offline viewer...');

  const payload = {
    title: options.title.trim() || 'Shared Folder',
    note: options.note.trim(),
    exportedAt: Date.now(),
    includeDownloadButtons: options.includeDownloadButtons,
    includeFolderTree: options.includeFolderTree,
    folders: serializedFolders,
    files: serializedFiles,
  };

  const photoCount = files.filter((f) => f.kind === 'image').length;
  const videoCount = files.filter((f) => f.kind === 'video').length;
  const textCount = files.filter((f) => f.kind === 'text').length;
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const metaParts: string[] = [];
  if (photoCount) metaParts.push(`${photoCount} ${photoCount === 1 ? 'photo' : 'photos'}`);
  if (videoCount) metaParts.push(`${videoCount} ${videoCount === 1 ? 'video' : 'videos'}`);
  if (textCount) metaParts.push(`${textCount} ${textCount === 1 ? 'text file' : 'text files'}`);
  metaParts.push(formatBytes(totalBytes));

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escapeHtml(payload.title)} — Offline Gallery</title>
<style>
  *,*::before,*::after{box-sizing:border-box}
  :root{--bg:#faf2f3;--surface:#fff9fa;--ink:#2d1920;--muted:#7b5b66;--line:#ead3d9;--accent:#9f2e52;--accent-soft:#f7dfe6}
  html,body{margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif;background:var(--bg);background-image:radial-gradient(ellipse 90% 55% at 12% 0%,rgba(244,211,222,0.55),transparent 65%),radial-gradient(ellipse 80% 50% at 95% 100%,rgba(242,220,206,0.42),transparent 62%);background-attachment:fixed;color:var(--ink);-webkit-font-smoothing:antialiased}
  button,input{font:inherit}
  .shell{max-width:1200px;margin:0 auto;padding:20px 16px 48px}
  .topbar{background:rgba(255,249,250,0.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}
  .topbar-inner{max-width:1200px;margin:0 auto;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .title-wrap{min-width:0;flex:1}
  .title{font-family:Georgia,"Times New Roman",serif;font-size:20px;font-weight:600;margin:0;letter-spacing:-0.01em;color:var(--accent);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .meta{font-size:12px;color:var(--muted);margin-top:2px}
  .note{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:16px;font-size:14px;line-height:1.55;color:#5c3d48;white-space:pre-wrap}
  .controls{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:16px}
  .crumbs{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
  .crumb-btn{border:0;background:transparent;color:var(--muted);padding:6px 8px;border-radius:8px;cursor:pointer;font-weight:500}
  .crumb-btn:hover{background:#e2e8f066;color:var(--ink)}
  .crumb-btn.active{color:var(--ink);font-weight:600}
  .toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%}
  @media(min-width:640px){.toolbar{width:auto}}
  .search{flex:1;min-width:160px;height:40px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--ink);font-size:14px}
  .search:focus{outline:2px solid #dd98ae;border-color:var(--accent)}
  .segs{display:flex;background:#f6e6ea;padding:3px;border-radius:10px;gap:2px}
  .seg{border:0;background:transparent;color:var(--muted);padding:6px 12px;border-radius:8px;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap}
  .seg.active{background:var(--surface);color:var(--ink);box-shadow:0 1px 2px rgba(0,0,0,0.06)}
  .section-label{font-size:12px;font-weight:600;color:var(--muted);margin:18px 0 10px}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  @media(min-width:640px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}}
  @media(min-width:1024px){.grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}}
  .folder-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;align-items:center;gap:12px;cursor:pointer;text-align:left;width:100%;transition:border-color 160ms,transform 160ms}
  .folder-card:hover{border-color:#dd98ae}
  .folder-icon{width:40px;height:40px;border-radius:10px;background:var(--accent-soft);color:var(--accent);display:flex;align-items:center;justify-content:center;flex-shrink:0}
  .folder-info{min-width:0}
  .folder-name{font-size:14px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .folder-sub{font-size:12px;color:var(--muted);margin-top:2px;font-variant-numeric:tabular-nums}
  .file-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;transition:border-color 160ms}
  .file-card:hover{border-color:#dd98ae}
  .thumb{aspect-ratio:4/3;background:#f6e6ea;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center}
  .thumb img{width:100%;height:100%;object-fit:cover;display:block}
  .thumb video{width:100%;height:100%;object-fit:cover;display:block;background:#1e1116}
  .text-thumb{width:100%;height:100%;padding:12px;background:#fdf6f7;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:1.5;color:#63444f;overflow:hidden;white-space:pre-wrap;text-align:left}
  .play-badge{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(30,17,22,0.28)}
  .play-circle{width:42px;height:42px;border-radius:999px;background:rgba(30,17,22,0.78);color:#fff;display:flex;align-items:center;justify-content:center}
  .card-body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:4px}
  .file-name{font-size:13px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .file-meta{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
  .empty{background:var(--surface);border:1px dashed #d8b8c1;border-radius:14px;padding:40px 20px;text-align:center;color:var(--muted);font-size:14px}
  .modal{position:fixed;inset:0;z-index:50;background:rgba(30,17,22,0.95);display:none;flex-direction:column;color:#fdf6f7}
  .modal.open{display:flex}
  .modal-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.1)}
  .modal-title{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
  .modal-sub{font-size:12px;color:#c9a9b3;font-variant-numeric:tabular-nums}
  .modal-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
  .icon-btn{min-width:40px;height:40px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;cursor:pointer;padding:0 12px;font-size:13px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:6px}
  .icon-btn:hover{background:rgba(255,255,255,0.18)}
  .modal-stage{flex:1;position:relative;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;min-height:0}
  .modal-stage img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px;transition:transform 180ms}
  .modal-stage img.zoomed{transform:scale(1.85);cursor:zoom-out}
  .modal-stage video{max-width:100%;max-height:100%;border-radius:8px;background:#000}
  .text-reader{width:100%;max-width:820px;max-height:100%;overflow:auto;background:#fff9fa;color:#2d1920;border-radius:12px;padding:24px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.65;white-space:pre-wrap;word-break:break-word}
  .nav-btn{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:999px;border:1px solid rgba(255,255,255,0.22);background:rgba(30,17,22,0.76);color:#fff;cursor:pointer;font-size:20px;display:flex;align-items:center;justify-content:center}
  .nav-btn.prev{left:12px}
  .nav-btn.next{right:12px}
  .foot{text-align:center;font-size:12px;color:var(--muted);margin-top:32px}
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="title-wrap">
      <h1 class="title" id="v-title">${escapeHtml(payload.title)}</h1>
      <div class="meta">${escapeHtml(metaParts.join(' · '))} · Offline view-only gallery</div>
    </div>
  </div>
</header>
<main class="shell">
  <div id="v-note"></div>
  <div class="controls">
    <nav class="crumbs" id="v-crumbs" aria-label="Folders"></nav>
    <div class="toolbar">
      <input id="v-search" class="search" type="search" placeholder="Search files or folders" aria-label="Search files" />
      <div class="segs" role="tablist" aria-label="Filter by type">
        <button class="seg active" data-filter="all" type="button">All</button>
        <button class="seg" data-filter="image" type="button">Photos</button>
        <button class="seg" data-filter="video" type="button">Videos</button>
        <button class="seg" data-filter="text" type="button">Text</button>
      </div>
    </div>
  </div>
  <div id="v-content"></div>
  <footer class="foot">This file works completely offline and shows only the items included when it was shared.</footer>
</main>

<div class="modal" id="v-modal" role="dialog" aria-modal="true" aria-label="File preview">
  <div class="modal-top">
    <div style="min-width:0;flex:1">
      <div class="modal-title" id="m-title"></div>
      <div class="modal-sub" id="m-sub"></div>
    </div>
    <div class="modal-actions">
      <button class="icon-btn" id="m-zoom" type="button" style="display:none">Zoom</button>
      <button class="icon-btn" id="m-copy" type="button" style="display:none">Copy</button>
      <button class="icon-btn" id="m-dl" type="button" style="display:none">Save</button>
      <button class="icon-btn" id="m-close" type="button">Close</button>
    </div>
  </div>
  <div class="modal-stage" id="m-stage">
    <button class="nav-btn prev" id="m-prev" type="button" aria-label="Previous">&#8249;</button>
    <button class="nav-btn next" id="m-next" type="button" aria-label="Next">&#8250;</button>
    <div id="m-body" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center"></div>
  </div>
</div>

<script id="vault-data" type="application/json">${escapeJsonForScript(payload)}</script>
<script>
(function(){
  const data = JSON.parse(document.getElementById('vault-data').textContent);
  let currentFolder = null;
  let filter = 'all';
  let query = '';
  let activeFiles = [];
  let modalIndex = -1;
  let zoomed = false;

  const noteEl = document.getElementById('v-note');
  if (data.note) {
    const div = document.createElement('div');
    div.className = 'note';
    div.textContent = data.note;
    noteEl.appendChild(div);
  }

  function fmtBytes(b){
    if(!b)return '0 B';
    const u=['B','KB','MB','GB'];
    const i=Math.min(Math.floor(Math.log(b)/Math.log(1024)),u.length-1);
    const v=b/Math.pow(1024,i);
    return (v>=100||i===0?Math.round(v):v.toFixed(1))+' '+u[i];
  }
  function fmtKind(k){return k==='image'?'Photo':k==='video'?'Video':k==='text'?'Text':'File';}

  function getFolderMap(){
    const m = new Map();
    data.folders.forEach(f=>m.set(f.id,f));
    return m;
  }
  function getTrail(fid){
    const map=getFolderMap(), trail=[], seen=new Set();
    let cur=fid;
    while(cur && !seen.has(cur)){
      seen.add(cur);
      const f=map.get(cur);
      if(!f)break;
      trail.unshift(f);
      cur=f.parentId;
    }
    return trail;
  }
  function countInside(fid){
    const set=new Set([fid]);
    let added=true;
    while(added){
      added=false;
      for(const f of data.folders){
        if(f.parentId && set.has(f.parentId) && !set.has(f.id)){set.add(f.id);added=true;}
      }
    }
    return data.files.filter(x=>x.folderId && set.has(x.folderId)).length;
  }

  function renderCrumbs(){
    const el=document.getElementById('v-crumbs');
    el.innerHTML='';
    const rootBtn=document.createElement('button');
    rootBtn.type='button';
    rootBtn.className='crumb-btn'+(currentFolder===null?' active':'');
    rootBtn.textContent='All files';
    rootBtn.onclick=()=>{currentFolder=null;render();};
    el.appendChild(rootBtn);
    if(data.includeFolderTree && currentFolder){
      getTrail(currentFolder).forEach(f=>{
        const sep=document.createElement('span');
        sep.textContent='/';
        el.appendChild(sep);
        const btn=document.createElement('button');
        btn.type='button';
        btn.className='crumb-btn'+(f.id===currentFolder?' active':'');
        btn.textContent=f.name;
        btn.onclick=()=>{currentFolder=f.id;render();};
        el.appendChild(btn);
      });
    }
  }

  function render(){
    renderCrumbs();
    const wrap=document.getElementById('v-content');
    wrap.innerHTML='';
    const q=query.trim().toLowerCase();

    const visibleFolders = data.includeFolderTree && !q && filter==='all'
      ? data.folders.filter(f=>(f.parentId||null)===currentFolder).sort((a,b)=>a.name.localeCompare(b.name))
      : [];

    const visibleFiles = data.files.filter(f=>{
      if(filter!=='all' && f.kind!==filter) return false;
      if(q) return f.name.toLowerCase().includes(q) || (f.textContent||'').toLowerCase().includes(q);
      if(filter!=='all' || !data.includeFolderTree) return true;
      return (f.folderId||null)===currentFolder;
    }).sort((a,b)=>a.name.localeCompare(b.name));

    activeFiles=visibleFiles;

    if(visibleFolders.length>0){
      const label=document.createElement('div');
      label.className='section-label';
      label.textContent='Folders';
      wrap.appendChild(label);
      const grid=document.createElement('div');
      grid.className='grid';
      visibleFolders.forEach(f=>{
        const btn=document.createElement('button');
        btn.type='button';
        btn.className='folder-card';
        btn.onclick=()=>{currentFolder=f.id;render();};
        const icon=document.createElement('div');
        icon.className='folder-icon';
        icon.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
        const info=document.createElement('div');
        info.className='folder-info';
        const nm=document.createElement('div');
        nm.className='folder-name';
        nm.textContent=f.name;
        const sub=document.createElement('div');
        sub.className='folder-sub';
        const cnt=countInside(f.id);
        sub.textContent=cnt+(cnt===1?' file':' files');
        info.appendChild(nm);info.appendChild(sub);
        btn.appendChild(icon);btn.appendChild(info);
        grid.appendChild(btn);
      });
      wrap.appendChild(grid);
    }

    if(visibleFiles.length>0){
      const label=document.createElement('div');
      label.className='section-label';
      label.textContent=q?'Matching files':'Files';
      wrap.appendChild(label);
      const grid=document.createElement('div');
      grid.className='grid';
      visibleFiles.forEach((f,idx)=>{
        const card=document.createElement('button');
        card.type='button';
        card.className='file-card';
        card.style.padding='0';
        card.style.textAlign='left';
        card.onclick=()=>openModal(idx);
        const thumb=document.createElement('div');
        thumb.className='thumb';
        if(f.kind==='image' && f.dataUrl){
          const img=document.createElement('img');
          img.src=f.dataUrl;
          img.alt=f.name;
          img.loading='lazy';
          thumb.appendChild(img);
        } else if(f.kind==='video' && f.dataUrl){
          const vid=document.createElement('video');
          vid.src=f.dataUrl;
          vid.preload='metadata';
          vid.muted=true;
          vid.playsInline=true;
          thumb.appendChild(vid);
          const ov=document.createElement('div');
          ov.className='play-badge';
          ov.innerHTML='<div class="play-circle">&#9658;</div>';
          thumb.appendChild(ov);
        } else if(f.kind==='text'){
          const pre=document.createElement('div');
          pre.className='text-thumb';
          pre.textContent=f.preview||'(Empty text file)';
          thumb.appendChild(pre);
        } else {
          thumb.textContent='File';
        }
        const body=document.createElement('div');
        body.className='card-body';
        const nm=document.createElement('div');
        nm.className='file-name';
        nm.textContent=f.name;
        const meta=document.createElement('div');
        meta.className='file-meta';
        meta.textContent=fmtKind(f.kind)+' · '+fmtBytes(f.size);
        body.appendChild(nm);body.appendChild(meta);
        card.appendChild(thumb);card.appendChild(body);
        grid.appendChild(card);
      });
      wrap.appendChild(grid);
    }

    if(visibleFolders.length===0 && visibleFiles.length===0){
      const empty=document.createElement('div');
      empty.className='empty';
      empty.textContent=q?'No files match your search.':'This folder has no files.';
      wrap.appendChild(empty);
    }
  }

  const modal=document.getElementById('v-modal');
  const mBody=document.getElementById('m-body');
  const mTitle=document.getElementById('m-title');
  const mSub=document.getElementById('m-sub');
  const mZoom=document.getElementById('m-zoom');
  const mCopy=document.getElementById('m-copy');
  const mDl=document.getElementById('m-dl');
  const mPrev=document.getElementById('m-prev');
  const mNext=document.getElementById('m-next');

  function triggerDownload(f){
    const a=document.createElement('a');
    if(f.kind==='text'){
      const blob=new Blob([f.textContent||''],{type:f.mimeType||'text/plain'});
      a.href=URL.createObjectURL(blob);
      a.download=f.name;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),3000);
    } else if(f.dataUrl){
      a.href=f.dataUrl;
      a.download=f.name;
      a.click();
    }
  }

  function openModal(idx){
    if(idx<0 || idx>=activeFiles.length) return;
    modalIndex=idx;
    zoomed=false;
    const f=activeFiles[idx];
    mTitle.textContent=f.name;
    mSub.textContent=fmtKind(f.kind)+' · '+fmtBytes(f.size)+' · '+(idx+1)+' of '+activeFiles.length;
    mBody.innerHTML='';
    mZoom.style.display=f.kind==='image'?'inline-flex':'none';
    mZoom.textContent='Zoom';
    mCopy.style.display=f.kind==='text'?'inline-flex':'none';
    mDl.style.display=data.includeDownloadButtons?'inline-flex':'none';
    mDl.onclick=()=>triggerDownload(f);
    mPrev.style.display=activeFiles.length>1?'flex':'none';
    mNext.style.display=activeFiles.length>1?'flex':'none';

    if(f.kind==='image' && f.dataUrl){
      const img=document.createElement('img');
      img.src=f.dataUrl;
      img.alt=f.name;
      img.onclick=()=>{zoomed=!zoomed;img.classList.toggle('zoomed',zoomed);mZoom.textContent=zoomed?'Reset':'Zoom';};
      mZoom.onclick=img.onclick;
      mBody.appendChild(img);
    } else if(f.kind==='video' && f.dataUrl){
      const vid=document.createElement('video');
      vid.src=f.dataUrl;
      vid.controls=true;
      vid.playsInline=true;
      vid.autoplay=true;
      mBody.appendChild(vid);
    } else if(f.kind==='text'){
      const div=document.createElement('div');
      div.className='text-reader';
      div.textContent=f.textContent||'';
      mCopy.onclick=()=>{
        if(navigator.clipboard){
          navigator.clipboard.writeText(f.textContent||'').then(()=>{
            mCopy.textContent='Copied';
            setTimeout(()=>{mCopy.textContent='Copy';},1500);
          });
        }
      };
      mBody.appendChild(div);
    } else if(f.dataUrl){
      const box=document.createElement('div');
      box.className='text-reader';
      box.style.textAlign='center';
      box.textContent='Preview is not available for this file type. Use Save to download it.';
      mBody.appendChild(box);
    }
    modal.classList.add('open');
  }

  function closeModal(){
    modal.classList.remove('open');
    mBody.innerHTML='';
    modalIndex=-1;
  }

  document.getElementById('m-close').onclick=closeModal;
  mPrev.onclick=()=>openModal((modalIndex-1+activeFiles.length)%activeFiles.length);
  mNext.onclick=()=>openModal((modalIndex+1)%activeFiles.length);
  document.addEventListener('keydown',e=>{
    if(!modal.classList.contains('open')) return;
    if(e.key==='Escape') closeModal();
    if(e.key==='ArrowLeft' && activeFiles.length>1) mPrev.click();
    if(e.key==='ArrowRight' && activeFiles.length>1) mNext.click();
  });

  let touchStartX=0;
  document.getElementById('m-stage').addEventListener('touchstart',e=>{
    if(e.touches.length===1) touchStartX=e.touches[0].clientX;
  },{passive:true});
  document.getElementById('m-stage').addEventListener('touchend',e=>{
    if(zoomed || activeFiles.length<=1) return;
    const dx=e.changedTouches[0].clientX - touchStartX;
    if(Math.abs(dx)>55){ if(dx>0) mPrev.click(); else mNext.click(); }
  },{passive:true});

  document.getElementById('v-search').addEventListener('input',e=>{query=e.target.value;render();});
  document.querySelectorAll('.seg').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.querySelectorAll('.seg').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      filter=btn.dataset.filter;
      render();
    });
  });

  render();
})();
</script>
</body>
</html>`;

  onProgress?.(100, 'Ready');
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const filename = `${sanitizeSlug(options.title || 'memories-gallery')}.html`;
  return { blob, filename };
}

/**
 * Generates a standard .zip archive preserving the exact folder structure.
 */
export async function buildZipBlob(
  folders: VaultFolder[],
  files: VaultFile[],
  archiveTitle: string,
  onProgress?: (percent: number, label: string) => void
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const folderMap = new Map<string, VaultFolder>();
  for (const f of folders) folderMap.set(f.id, f);

  const getPath = (folderId: string | null): string => {
    if (!folderId) return '';
    const segments: string[] = [];
    const seen = new Set<string>();
    let cursor: string | null = folderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const folder = folderMap.get(cursor);
      if (!folder) break;
      segments.unshift(sanitizeFilename(folder.name));
      cursor = folder.parentId;
    }
    return segments.join('/');
  };

  // Create empty folders explicitly
  for (const folder of folders) {
    const p = getPath(folder.id);
    if (p) zip.folder(p);
  }

  // Deduplicate filenames within each folder path & collect viewer entries
  const usedNames = new Map<string, number>();
  const folderIdSet = new Set(folders.map((f) => f.id));
  const viewerFolders = folders.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId && folderIdSet.has(f.parentId) ? f.parentId : null,
  }));
  const viewerFiles: Array<{
    id: string;
    name: string;
    folderId: string | null;
    kind: string;
    mimeType: string;
    size: number;
    createdAt: number;
    relPath?: string;
    textContent?: string;
    preview?: string;
  }> = [];

  for (const file of files) {
    const dir = getPath(file.folderId);
    const cleanName = sanitizeFilename(file.name);
    const key = `${dir}/${cleanName}`.toLowerCase();
    const count = usedNames.get(key) ?? 0;
    usedNames.set(key, count + 1);
    let finalName = cleanName;
    if (count > 0) {
      const dot = cleanName.lastIndexOf('.');
      finalName =
        dot > 0
          ? `${cleanName.slice(0, dot)} (${count})${cleanName.slice(dot)}`
          : `${cleanName} (${count})`;
    }
    const targetPath = dir ? `${dir}/${finalName}` : finalName;
    zip.file(targetPath, file.blob);

    const encodedRel = './' + targetPath.split('/').map(encodeURIComponent).join('/');
    const parentId = file.folderId && folderIdSet.has(file.folderId) ? file.folderId : null;
    if (file.kind === 'text') {
      const textContent = await file.blob.text();
      viewerFiles.push({
        id: file.id,
        name: finalName,
        folderId: parentId,
        kind: file.kind,
        mimeType: file.mimeType || 'text/plain',
        size: file.size,
        createdAt: file.createdAt,
        relPath: encodedRel,
        textContent,
        preview: textContent.slice(0, 260),
      });
    } else {
      viewerFiles.push({
        id: file.id,
        name: finalName,
        folderId: parentId,
        kind: file.kind,
        mimeType: file.mimeType || 'application/octet-stream',
        size: file.size,
        createdAt: file.createdAt,
        relPath: encodedRel,
      });
    }
  }

  // Add a colorful, offline-ready index.html viewer inside the ZIP so double-clicking
  // index.html after extracting opens the full gallery without internet or a server.
  const zipTitle = archiveTitle.trim() || 'Shared Folder';
  const photoCount = files.filter((f) => f.kind === 'image').length;
  const videoCount = files.filter((f) => f.kind === 'video').length;
  const textCount = files.filter((f) => f.kind === 'text').length;
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const metaParts: string[] = [];
  if (photoCount) metaParts.push(`${photoCount} ${photoCount === 1 ? 'photo' : 'photos'}`);
  if (videoCount) metaParts.push(`${videoCount} ${videoCount === 1 ? 'video' : 'videos'}`);
  if (textCount) metaParts.push(`${textCount} ${textCount === 1 ? 'text file' : 'text files'}`);
  metaParts.push(formatBytes(totalBytes));

  const zipPayload = {
    title: zipTitle,
    note: '',
    exportedAt: Date.now(),
    includeDownloadButtons: true,
    includeFolderTree: true,
    folders: viewerFolders,
    files: viewerFiles,
  };

  const zipViewerHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escapeHtml(zipTitle)} — Offline Gallery</title>
<style>
  *,*::before,*::after{box-sizing:border-box}
  :root{--bg:#faf2f3;--surface:#fff9fa;--ink:#2d1920;--muted:#7b5b66;--line:#ead3d9;--accent:#9f2e52;--accent-soft:#f7dfe6}
  html,body{margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif;background:var(--bg);background-image:radial-gradient(ellipse 90% 55% at 12% 0%,rgba(244,211,222,0.55),transparent 65%),radial-gradient(ellipse 80% 50% at 95% 100%,rgba(242,220,206,0.42),transparent 62%);background-attachment:fixed;color:var(--ink);-webkit-font-smoothing:antialiased}
  button,input{font:inherit}
  .topbar{background:rgba(255,249,250,0.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}
  .topbar-inner{max-width:1200px;margin:0 auto;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
  .title{font-family:Georgia,"Times New Roman",serif;font-size:20px;font-weight:600;margin:0;color:var(--accent)}
  .meta{font-size:12px;color:var(--muted);margin-top:2px}
  .shell{max-width:1200px;margin:0 auto;padding:20px 16px 48px}
  .controls{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:16px}
  .crumbs{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
  .crumb-btn{border:0;background:transparent;color:var(--muted);padding:6px 8px;border-radius:8px;cursor:pointer;font-weight:500}
  .crumb-btn:hover{background:#e2e8f066;color:var(--ink)}
  .crumb-btn.active{color:var(--ink);font-weight:600}
  .toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .search{height:40px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--ink);font-size:14px;min-width:180px}
  .segs{display:flex;background:#f6e6ea;padding:3px;border-radius:10px;gap:2px}
  .seg{border:0;background:transparent;color:var(--muted);padding:6px 12px;border-radius:8px;font-size:13px;font-weight:500;cursor:pointer}
  .seg.active{background:var(--surface);color:var(--ink);box-shadow:0 1px 2px rgba(0,0,0,0.06)}
  .section-label{font-size:12px;font-weight:600;color:var(--muted);margin:18px 0 10px}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  @media(min-width:640px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}}
  @media(min-width:1024px){.grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}}
  .folder-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;align-items:center;gap:12px;cursor:pointer;text-align:left;width:100%}
  .folder-card:hover{border-color:#dd98ae}
  .folder-icon{width:40px;height:40px;border-radius:10px;background:var(--accent-soft);color:var(--accent);display:flex;align-items:center;justify-content:center;flex-shrink:0}
  .folder-name{font-size:14px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .folder-sub{font-size:12px;color:var(--muted);margin-top:2px}
  .file-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;padding:0;text-align:left}
  .file-card:hover{border-color:#dd98ae}
  .thumb{aspect-ratio:4/3;background:#f6e6ea;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;width:100%}
  .thumb img,.thumb video{width:100%;height:100%;object-fit:cover;display:block}
  .text-thumb{width:100%;height:100%;padding:12px;background:#fdf6f7;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:1.5;color:#63444f;overflow:hidden;white-space:pre-wrap;text-align:left}
  .play-badge{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(30,17,22,0.28)}
  .play-circle{width:42px;height:42px;border-radius:999px;background:rgba(30,17,22,0.78);color:#fff;display:flex;align-items:center;justify-content:center}
  .card-body{padding:10px 12px 12px;width:100%}
  .file-name{font-size:13px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .file-meta{font-size:12px;color:var(--muted);margin-top:2px}
  .empty{background:var(--surface);border:1px dashed #d8b8c1;border-radius:14px;padding:40px 20px;text-align:center;color:var(--muted);font-size:14px}
  .modal{position:fixed;inset:0;z-index:50;background:rgba(30,17,22,0.95);display:none;flex-direction:column;color:#fdf6f7}
  .modal.open{display:flex}
  .modal-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.1)}
  .modal-title{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .modal-sub{font-size:12px;color:#c9a9b3}
  .modal-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
  .icon-btn{min-width:40px;height:40px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;cursor:pointer;padding:0 12px;font-size:13px;font-weight:500;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
  .icon-btn:hover{background:rgba(255,255,255,0.18)}
  .modal-stage{flex:1;position:relative;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;min-height:0}
  .modal-stage img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px}
  .modal-stage video{max-width:100%;max-height:100%;border-radius:8px;background:#000}
  .text-reader{width:100%;max-width:820px;max-height:100%;overflow:auto;background:#fff9fa;color:#2d1920;border-radius:12px;padding:24px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.65;white-space:pre-wrap;word-break:break-word}
  .nav-btn{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:999px;border:1px solid rgba(255,255,255,0.22);background:rgba(30,17,22,0.76);color:#fff;cursor:pointer;font-size:20px;display:flex;align-items:center;justify-content:center}
  .nav-btn.prev{left:12px}.nav-btn.next{right:12px}
  .foot{text-align:center;font-size:12px;color:var(--muted);margin-top:32px}
</style>
</head>
<body>
<header class="topbar"><div class="topbar-inner"><div><h1 class="title">${escapeHtml(zipTitle)}</h1><div class="meta">${escapeHtml(metaParts.join(' · '))} · Offline Archive Viewer</div></div></div></header>
<main class="shell">
  <div class="controls">
    <nav class="crumbs" id="v-crumbs"></nav>
    <div class="toolbar">
      <input id="v-search" class="search" type="search" placeholder="Search files or folders" />
      <div class="segs">
        <button class="seg active" data-filter="all" type="button">All</button>
        <button class="seg" data-filter="image" type="button">Photos</button>
        <button class="seg" data-filter="video" type="button">Videos</button>
        <button class="seg" data-filter="text" type="button">Text</button>
      </div>
    </div>
  </div>
  <div id="v-content"></div>
  <footer class="foot">Extract the ZIP folder first, then open index.html to browse all photos, videos, and text files offline.</footer>
</main>
<div class="modal" id="v-modal"><div class="modal-top"><div style="min-width:0;flex:1"><div class="modal-title" id="m-title"></div><div class="modal-sub" id="m-sub"></div></div><div class="modal-actions"><a class="icon-btn" id="m-open" target="_blank" rel="noopener">Open file</a><button class="icon-btn" id="m-close" type="button">Close</button></div></div><div class="modal-stage"><button class="nav-btn prev" id="m-prev" type="button">&#8249;</button><button class="nav-btn next" id="m-next" type="button">&#8250;</button><div id="m-body" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center"></div></div></div>
<script id="zip-data" type="application/json">${escapeJsonForScript(zipPayload)}</script>
<script>
(function(){
  var data=JSON.parse(document.getElementById('zip-data').textContent);
  var currentFolder=null,filter='all',query='',activeFiles=[],modalIndex=-1;
  function fmtBytes(b){if(!b)return'0 B';var u=['B','KB','MB','GB'],i=Math.min(Math.floor(Math.log(b)/Math.log(1024)),u.length-1),v=b/Math.pow(1024,i);return(v>=100||i===0?Math.round(v):v.toFixed(1))+' '+u[i];}
  function fmtKind(k){return k==='image'?'Photo':k==='video'?'Video':k==='text'?'Text':'File';}
  function countInside(fid){var s={};s[fid]=true;var a=true;while(a){a=false;data.folders.forEach(function(f){if(f.parentId&&s[f.parentId]&&!s[f.id]){s[f.id]=true;a=true;}});}return data.files.filter(function(x){return x.folderId&&s[x.folderId];}).length;}
  function renderCrumbs(){
    var el=document.getElementById('v-crumbs');el.innerHTML='';
    var root=document.createElement('button');root.type='button';root.className='crumb-btn'+(currentFolder===null?' active':'');root.textContent='All files';root.onclick=function(){currentFolder=null;render();};el.appendChild(root);
    if(currentFolder){
      var map={};data.folders.forEach(function(f){map[f.id]=f;});
      var trail=[],cur=currentFolder,seen={};
      while(cur&&!seen[cur]){seen[cur]=true;var fo=map[cur];if(!fo)break;trail.unshift(fo);cur=fo.parentId;}
      trail.forEach(function(f){var sep=document.createElement('span');sep.textContent='/';el.appendChild(sep);var b=document.createElement('button');b.type='button';b.className='crumb-btn'+(f.id===currentFolder?' active':'');b.textContent=f.name;b.onclick=function(){currentFolder=f.id;render();};el.appendChild(b);});
    }
  }
  function render(){
    renderCrumbs();
    var wrap=document.getElementById('v-content');wrap.innerHTML='';
    var q=query.trim().toLowerCase();
    var vf=!q&&filter==='all'?data.folders.filter(function(f){return(f.parentId||null)===currentFolder;}):[];
    var vx=data.files.filter(function(f){if(filter!=='all'&&f.kind!==filter)return false;if(q)return f.name.toLowerCase().indexOf(q)>=0||(f.textContent||'').toLowerCase().indexOf(q)>=0;if(filter!=='all')return true;return(f.folderId||null)===currentFolder;});
    activeFiles=vx;
    if(vf.length){
      var l1=document.createElement('div');l1.className='section-label';l1.textContent='Folders';wrap.appendChild(l1);
      var g1=document.createElement('div');g1.className='grid';
      vf.forEach(function(f){var btn=document.createElement('button');btn.type='button';btn.className='folder-card';btn.onclick=function(){currentFolder=f.id;render();};btn.innerHTML='<div class="folder-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></div><div style="min-width:0"><div class="folder-name"></div><div class="folder-sub"></div></div>';btn.querySelector('.folder-name').textContent=f.name;var c=countInside(f.id);btn.querySelector('.folder-sub').textContent=c+(c===1?' file':' files');g1.appendChild(btn);});
      wrap.appendChild(g1);
    }
    if(vx.length){
      var l2=document.createElement('div');l2.className='section-label';l2.textContent=q?'Matching files':'Files';wrap.appendChild(l2);
      var g2=document.createElement('div');g2.className='grid';
      vx.forEach(function(f,idx){
        var card=document.createElement('button');card.type='button';card.className='file-card';card.onclick=function(){openModal(idx);};
        var th=document.createElement('div');th.className='thumb';
        if(f.kind==='image'&&f.relPath){var im=document.createElement('img');im.src=f.relPath;im.alt=f.name;im.loading='lazy';th.appendChild(im);}
        else if(f.kind==='video'&&f.relPath){var vd=document.createElement('video');vd.src=f.relPath;vd.preload='metadata';vd.muted=true;th.appendChild(vd);var pb=document.createElement('div');pb.className='play-badge';pb.innerHTML='<div class="play-circle">&#9658;</div>';th.appendChild(pb);}
        else if(f.kind==='text'){var tx=document.createElement('div');tx.className='text-thumb';tx.textContent=f.preview||'(Empty text file)';th.appendChild(tx);}
        else{th.textContent='File';}
        var bd=document.createElement('div');bd.className='card-body';
        var nm=document.createElement('div');nm.className='file-name';nm.textContent=f.name;
        var mt=document.createElement('div');mt.className='file-meta';mt.textContent=fmtKind(f.kind)+' · '+fmtBytes(f.size);
        bd.appendChild(nm);bd.appendChild(mt);card.appendChild(th);card.appendChild(bd);g2.appendChild(card);
      });
      wrap.appendChild(g2);
    }
    if(!vf.length&&!vx.length){var e=document.createElement('div');e.className='empty';e.textContent=q?'No files match your search.':'This folder has no files.';wrap.appendChild(e);}
  }
  function openModal(idx){
    if(idx<0||idx>=activeFiles.length)return;
    modalIndex=idx;var f=activeFiles[idx];
    document.getElementById('m-title').textContent=f.name;
    document.getElementById('m-sub').textContent=fmtKind(f.kind)+' · '+fmtBytes(f.size)+' · '+(idx+1)+' of '+activeFiles.length;
    var op=document.getElementById('m-open');op.href=f.relPath||'#';op.style.display=f.relPath?'inline-flex':'none';
    document.getElementById('m-prev').style.display=activeFiles.length>1?'flex':'none';
    document.getElementById('m-next').style.display=activeFiles.length>1?'flex':'none';
    var b=document.getElementById('m-body');b.innerHTML='';
    if(f.kind==='image'&&f.relPath){var im=document.createElement('img');im.src=f.relPath;im.alt=f.name;b.appendChild(im);}
    else if(f.kind==='video'&&f.relPath){var vd=document.createElement('video');vd.src=f.relPath;vd.controls=true;vd.autoplay=true;b.appendChild(vd);}
    else if(f.kind==='text'){var d=document.createElement('div');d.className='text-reader';d.textContent=f.textContent||'';b.appendChild(d);}
    document.getElementById('v-modal').classList.add('open');
  }
  function closeModal(){document.getElementById('v-modal').classList.remove('open');document.getElementById('m-body').innerHTML='';}
  document.getElementById('m-close').onclick=closeModal;
  document.getElementById('m-prev').onclick=function(){openModal((modalIndex-1+activeFiles.length)%activeFiles.length);};
  document.getElementById('m-next').onclick=function(){openModal((modalIndex+1)%activeFiles.length);};
  document.getElementById('v-search').addEventListener('input',function(e){query=e.target.value;render();});
  document.querySelectorAll('.seg').forEach(function(btn){btn.addEventListener('click',function(){document.querySelectorAll('.seg').forEach(function(x){x.classList.remove('active');});btn.classList.add('active');filter=btn.dataset.filter;render();});});
  document.addEventListener('keydown',function(e){if(!document.getElementById('v-modal').classList.contains('open'))return;if(e.key==='Escape')closeModal();if(e.key==='ArrowLeft')document.getElementById('m-prev').click();if(e.key==='ArrowRight')document.getElementById('m-next').click();});
  render();
})();
</script>
</body>
</html>`;

  zip.file('index.html', zipViewerHtml);

  onProgress?.(15, 'Compressing archive...');
  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } },
    (meta) => {
      onProgress?.(Math.round(meta.percent), `Compressing (${Math.round(meta.percent)}%)`);
    }
  );
  onProgress?.(100, 'Ready');
  return { blob, filename: `${sanitizeSlug(archiveTitle || 'memories-files')}.zip` };
}

/**
 * Exports a portable .memories.json backup that can be imported onto another device locally.
 */
export async function buildBackupBlob(
  folders: VaultFolder[],
  files: VaultFile[],
  title: string,
  onProgress?: (percent: number, label: string) => void
): Promise<{ blob: Blob; filename: string }> {
  const folderIdSet = new Set(folders.map((f) => f.id));
  const payloadFiles: BackupPayload['files'] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(
      Math.round(((i + 0.5) / Math.max(files.length, 1)) * 90),
      `Packing ${file.name}`
    );
    const dataUrl = await blobToDataUrl(file.blob);
    payloadFiles.push({
      id: file.id,
      name: file.name,
      folderId: file.folderId && folderIdSet.has(file.folderId) ? file.folderId : null,
      kind: file.kind,
      mimeType: file.mimeType,
      size: file.size,
      dataUrl,
      textPreview: file.textPreview,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt,
    });
  }

  const payload: BackupPayload = {
    format: 'memories-backup',
    version: 1,
    exportedAt: Date.now(),
    title: title.trim() || 'Memories Backup',
    folders: folders.map((f) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId && folderIdSet.has(f.parentId) ? f.parentId : null,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
    })),
    files: payloadFiles,
  };

  onProgress?.(100, 'Ready');
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  return {
    blob,
    filename: `${sanitizeSlug(title || 'memories')}.memories.json`,
  };
}

/**
 * Parses and remaps IDs from a .memories.json (or legacy .foliovault.json) backup file.
 */
export async function parseBackupFile(file: File): Promise<{ folders: VaultFolder[]; files: VaultFile[] }> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<BackupPayload>;
  const isValidFormat = parsed.format === 'memories-backup' || parsed.format === 'foliovault-backup';
  if (!isValidFormat || !Array.isArray(parsed.folders) || !Array.isArray(parsed.files)) {
    throw new Error('This file is not a valid Memories backup (.memories.json).');
  }

  const idMap = new Map<string, string>();
  for (const f of parsed.folders) {
    idMap.set(f.id, createId('fld'));
  }

  const folders: VaultFolder[] = parsed.folders.map((f) => ({
    id: idMap.get(f.id) || createId('fld'),
    name: f.name || 'Imported Folder',
    parentId: f.parentId ? idMap.get(f.parentId) || null : null,
    createdAt: f.createdAt || Date.now(),
    updatedAt: f.updatedAt || Date.now(),
  }));

  const files: VaultFile[] = parsed.files.map((item) => {
    const blob = dataUrlToBlob(item.dataUrl || '', item.mimeType || 'application/octet-stream');
    return {
      id: createId('fil'),
      name: item.name || 'Imported File',
      folderId: item.folderId ? idMap.get(item.folderId) || null : null,
      kind: item.kind || detectFileKind(item.mimeType || '', item.name || ''),
      mimeType: item.mimeType || blob.type || 'application/octet-stream',
      size: blob.size || item.size || 0,
      blob,
      textPreview: item.textPreview,
      createdAt: item.createdAt || Date.now(),
      updatedAt: item.updatedAt || Date.now(),
    };
  });

  return { folders, files };
}

/**
 * Checks whether saving directly to a local OS folder (File System Access API) is supported.
 */
export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

interface DirectoryHandleLike {
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirectoryHandleLike>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

/**
 * Saves folders and files straight into a real directory on the user's device storage.
 */
export async function saveToDeviceDirectory(
  folders: VaultFolder[],
  files: VaultFile[],
  onProgress?: (percent: number, label: string) => void
): Promise<number> {
  const picker = (window as unknown as { showDirectoryPicker: (opts?: { mode?: string }) => Promise<DirectoryHandleLike> }).showDirectoryPicker;
  const rootHandle = await picker({ mode: 'readwrite' });

  const folderMap = new Map<string, VaultFolder>();
  for (const f of folders) folderMap.set(f.id, f);

  const ensureDir = async (folderId: string | null): Promise<DirectoryHandleLike> => {
    if (!folderId) return rootHandle;
    const segments: string[] = [];
    const seen = new Set<string>();
    let cur: string | null = folderId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const fld = folderMap.get(cur);
      if (!fld) break;
      segments.unshift(sanitizeFilename(fld.name));
      cur = fld.parentId;
    }
    let handle = rootHandle;
    for (const seg of segments) {
      handle = await handle.getDirectoryHandle(seg, { create: true });
    }
    return handle;
  };

  for (const folder of folders) {
    await ensureDir(folder.id);
  }

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(
      Math.round(((i + 1) / Math.max(files.length, 1)) * 100),
      `Saving ${file.name} (${i + 1}/${files.length})`
    );
    const dirHandle = await ensureDir(file.folderId);
    const fileHandle = await dirHandle.getFileHandle(sanitizeFilename(file.name), { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(file.blob);
    await writable.close();
  }

  return files.length;
}

export function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  return true;
}

export async function shareGeneratedFile(blob: Blob, filename: string, title: string, text: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof navigator.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
    try {
      await navigator.share({
        title,
        text,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to download if share fails
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}
