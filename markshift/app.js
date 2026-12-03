import { convertDocument, exportZip, checkComponents } from './engine.js';
const $ = id => document.getElementById(id);
let files = [], selected = null, busy = false, previewMode = false, toastTimer;
const el = (tag, text, cls) => {const node=document.createElement(tag); if(text!==undefined) node.textContent=text; if(cls) node.className=cls; return node;};
const stem = name => name.replace(/\.[^.]+$/, '');
const size = n => n<1024 ? `${n} Б` : n<1024**2 ? `${(n/1024).toFixed(1)} КБ` : `${(n/1024**2).toFixed(1)} МБ`;
const notify = message => { $('toast').textContent=message; $('toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,4200); };
const current = () => files.find(x=>x.id===selected && x.state==='done');
const done = () => files.filter(x=>x.state==='done');
function refreshQueue(){
  const q=$('queue'); q.replaceChildren();
  $('count').textContent=`Файлов: ${files.length}`; $('qcount').textContent=files.length;
  if(!files.length) q.append(el('div','Добавленные файлы появятся здесь','queue-empty'));
  for(const item of files){
    const row=el('div',undefined,'file-row'+(selected===item.id?' selected':''));
    row.append(el('div',item.file.name.split('.').pop().toUpperCase(),'file-type'));
    const button=el('button',undefined,'file-info'); button.type='button'; button.title=item.error||item.file.name;
    button.append(el('strong',item.file.name),el('small',size(item.file.size)+' · '+({pending:'В очереди',working:'Конвертация…',done:'Готово',error:'Ошибка: '+item.error}[item.state])));
    button.disabled=item.state!=='done'; button.onclick=()=>{selected=item.id; refreshQueue(); refreshOutput();};
    const remove=el('button','×','remove'); remove.type='button'; remove.title='Удалить '+item.file.name; remove.setAttribute('aria-label',remove.title); remove.disabled=busy;
    remove.onclick=()=>{files=files.filter(x=>x.id!==item.id); if(selected===item.id)selected=done()[0]?.id??null; refreshQueue(); refreshOutput();};
    row.append(button,remove); q.append(row);
  }
  $('clear').disabled=busy||!files.length; $('choose').disabled=busy; $('file').disabled=busy;
  $('convert').disabled=busy||!files.length; $('convert').firstChild.textContent=busy?'Конвертация… ':files.some(x=>x.state!=='done')?'Конвертировать ':'Повторить конвертацию ';
  for(const id of ['ocr','lang','tables','headings','pages']) $(id).disabled=busy;
  $('zip').disabled=busy||!done().length;
  $('resultCount').textContent=done().length?`Готово: ${done().length} / ${files.length}`:'Нет результата';
}
function addFiles(incoming){
  if(busy)return; let rejected=0;
  for(const file of incoming){
    if(!/\.(pdf|docx)$/i.test(file.name)||file.size>100*1024**2||!file.size||files.length>=100){rejected++; continue;}
    if(files.some(x=>x.file.name===file.name&&x.file.size===file.size&&x.file.lastModified===file.lastModified))continue;
    files.push({id:crypto.randomUUID(),file,state:'pending',markdown:'',warnings:[]});
  }
  if(rejected)notify(`Не добавлено файлов: ${rejected}. Проверьте формат, размер и лимит очереди (100).`);
  refreshQueue();
}
function stats(){const text=current()?.markdown??''; $('stats').textContent=`${text.length.toLocaleString('ru-RU')} символов · ${text?text.replace(/\n$/,'').split('\n').length:0} строк`;}
function refreshOutput(){
  const item=current(); $('empty').hidden=!!item; $('editor').hidden=!item||previewMode; $('preview').hidden=!item||!previewMode;
  $('outputName').hidden=!item; $('outputName').textContent=item?stem(item.file.name)+'.md':'';
  $('editor').value=item?.markdown??''; $('copy').disabled=!item; $('download').disabled=!item;
  $('warnings').hidden=!item?.warnings.length; $('warnings').replaceChildren();
  if(item?.warnings.length){const list=el('ul'); for(const w of item.warnings)list.append(el('li',w)); $('warnings').append(el('strong','Замечания к конвертации'),list);}
  if(item&&previewMode)renderMarkdown(item.markdown); stats();
}
function appendInline(parent,text){
  // Deliberately never use innerHTML: document content is untrusted.
  const pattern=/\\([\\`*_\[\]<>|])|\*\*([^*]+)\*\*|~~([^~]+)~~|`([^`]+)`|\*([^*]+)\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let pos=0; for(const m of text.matchAll(pattern)){parent.append(document.createTextNode(text.slice(pos,m.index))); if(m[1])parent.append(document.createTextNode(m[1]));else if(m[2])parent.append(el('strong',m[2]));else if(m[3])parent.append(el('s',m[3]));else if(m[4])parent.append(el('code',m[4]));else if(m[5])parent.append(el('em',m[5]));else if(m[6]){const link=el('span',m[6]);link.title=m[7];parent.append(link);} pos=m.index+m[0].length;}
  parent.append(document.createTextNode(text.slice(pos)));
}
function renderMarkdown(text){
  const root=$('preview');root.replaceChildren();const lines=text.split('\n');let i=0;
  const cells=line=>line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(x=>x.trim());
  while(i<lines.length){const line=lines[i]; if(!line.trim()||/^\s*<!--.*-->\s*$/.test(line)){i++;continue;}
    if(/^```/.test(line)){const code=[];i++;while(i<lines.length&&!/^```/.test(lines[i]))code.push(lines[i++]);i++;root.append(el('pre',code.join('\n')));continue;}
    const h=line.match(/^(#{1,6})\s+(.+)/);if(h){const node=el('h'+h[1].length);appendInline(node,h[2]);root.append(node);i++;continue;}
    if(/^\s*\|/.test(line)&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1]||'')){const table=el('table');const row=(value,tag)=>{const tr=el('tr');for(const c of cells(value)){const td=el(tag);appendInline(td,c.replaceAll('<br>',' / '));tr.append(td);}return tr;};const head=el('thead');head.append(row(line,'th'));table.append(head);i+=2;const body=el('tbody');while(i<lines.length&&/^\s*\|/.test(lines[i]))body.append(row(lines[i++],'td'));table.append(body);root.append(table);continue;}
    if(/^\s*(?:[-+*]|\d+\.)\s+/.test(line)){const ordered=/^\s*\d+\./.test(line);const list=el(ordered?'ol':'ul');const re=ordered?/^\s*\d+\.\s+/:/^\s*[-+*]\s+/;while(i<lines.length&&re.test(lines[i])){const li=el('li');appendInline(li,lines[i++].replace(re,''));list.append(li);}root.append(list);continue;}
    const node=el(line.startsWith('> ')?'blockquote':'p');appendInline(node,line.replace(/^> /,''));root.append(node);i++;
  }
}
async function run(){
  if(busy||!files.length)return;
  let queue=files.filter(x=>x.state!=='done');if(!queue.length){if(!confirm('Перезапустить конвертацию? Изменения в редакторе будут заменены.'))return;queue=[...files];}
  busy=true; $('progress').hidden=false; $('bar').value=0;
  const settings={ocr:$('ocr').value,lang:$('lang').value,tables:+$('tables').checked,headings:+$('headings').checked,pages:+$('pages').checked};
  for(let i=0;i<queue.length;i++){
    const item=queue[i];item.state='working';item.error='';$('progressText').textContent=`Файл ${i+1} из ${queue.length}: ${item.file.name}`;refreshQueue();refreshOutput();
    try{const result=await convertDocument(item.file,settings,(fraction,message)=>{$('bar').value=(i+fraction)/queue.length*100;$('progressText').textContent=`Файл ${i+1} из ${queue.length}: ${message}`;});item.markdown=result.markdown;item.warnings=result.warnings;item.state='done';if(!current())selected=item.id;}
    catch(e){item.state='error';item.error=e.message||'Ошибка конвертации';}
    $('bar').value=(i+1)/queue.length*100;refreshQueue();refreshOutput();
  }
  busy=false;$('progressText').textContent=`Завершено. Успешно: ${queue.filter(x=>x.state==='done').length} из ${queue.length}.`;refreshQueue();refreshOutput();
  if(queue.some(x=>x.state==='error'))notify('Некоторые файлы не обработаны. Причина указана в очереди.');
}
function save(blob,name){const url=URL.createObjectURL(blob);const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
$('file').onchange=e=>{addFiles(e.target.files);e.target.value='';};$('choose').onclick=e=>{e.stopPropagation();$('file').click();};$('drop').onclick=()=>{if(!busy)$('file').click();};$('drop').onkeydown=e=>{if(e.target===$('drop')&&['Enter',' '].includes(e.key)){e.preventDefault();if(!busy)$('file').click();}};
for(const type of ['dragenter','dragover'])$('drop').addEventListener(type,e=>{e.preventDefault();if(!busy)$('drop').classList.add('drag');});$('drop').addEventListener('dragleave',()=> $('drop').classList.remove('drag'));$('drop').addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('drag');addFiles(e.dataTransfer.files);});window.addEventListener('dragover',e=>e.preventDefault());window.addEventListener('drop',e=>e.preventDefault());
$('clear').onclick=()=>{if(done().length&&!confirm('Удалить все файлы и результаты из очереди?'))return;files=[];selected=null;$('progress').hidden=true;refreshQueue();refreshOutput();};$('convert').onclick=run;
$('editor').oninput=()=>{const item=current();if(item)item.markdown=$('editor').value;stats();};
function setView(value){previewMode=value;for(const [id,active] of [['sourceTab',!value],['previewTab',value]]){$(id).classList.toggle('active',active);$(id).setAttribute('aria-pressed',String(active));}refreshOutput();}
$('sourceTab').onclick=()=>setView(false);$('previewTab').onclick=()=>setView(true);
$('copy').onclick=async()=>{if(!current())return;try{await navigator.clipboard.writeText(current().markdown);notify('Markdown скопирован.');}catch{setView(false);$('editor').focus();$('editor').select();notify('Текст выделен. Нажмите Ctrl+C.');}};
$('download').onclick=()=>{const item=current();if(item)save(new Blob([item.markdown],{type:'text/markdown;charset=utf-8'}),stem(item.file.name)+'.md');};
$('zip').onclick=async()=>{try{$('zip').disabled=true;const blob=await exportZip(done().map(x=>({name:stem(x.file.name),markdown:x.markdown})));save(blob,'markshift-export.zip');}catch(e){notify(e.message);}finally{$('zip').disabled=busy||!done().length;}};
$('theme').onclick=()=>{const next=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=next;try{localStorage.setItem('markshift-theme',next);}catch{}};
try{document.documentElement.dataset.theme=localStorage.getItem('markshift-theme')||'light';}catch{}
checkComponents().then(message=>{$('deps').textContent=message;});
refreshQueue();refreshOutput();
