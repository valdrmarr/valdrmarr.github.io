import {groupLines, layoutMarkdown, escapeMd} from './pdf-layout.mjs';
const asset = path => new URL('./vendor/'+path,import.meta.url).href;
const loaded = new Map();
function script(path, name) {
  if(globalThis[name])return Promise.resolve(globalThis[name]);
  if(loaded.has(path))return loaded.get(path);
  const promise=new Promise((resolve,reject)=>{
    const tag=document.createElement('script');tag.src=asset(path);tag.async=true;
    tag.onload=()=>globalThis[name]?resolve(globalThis[name]):reject(new Error('Компонент не инициализирован: '+name));
    tag.onerror=()=>{tag.remove();reject(new Error('Не удалось загрузить '+name+'. Проверьте папку vendor и интернет.'));};document.head.append(tag);
  }).catch(e=>{loaded.delete(path);throw e;});loaded.set(path,promise);return promise;
}
let pdfPromise;
function pdfEngine(){return pdfPromise??=(import(asset('pdfjs/legacy/build/pdf.mjs')).then(pdf=>{pdf.GlobalWorkerOptions.workerSrc=asset('pdfjs/legacy/build/pdf.worker.mjs');return pdf;}).catch(e=>{pdfPromise=null;throw new Error('PDF.js не загрузился: '+e.message); }));}
const uniq = array => [...new Set(array)];
const finish = text => text.replace(/\r\n?/g,'\n').trim()+'\n';
async function docx(file,progress){
  progress(.05,'Загрузка Word-компонентов…');
  const [mammoth,Turndown,gfm]=await Promise.all([script('mammoth/mammoth.browser.js','mammoth'),script('turndown/dist/turndown.js','TurndownService'),script('gfm/dist/turndown-plugin-gfm.js','turndownPluginGfm')]);
  progress(.25,'Извлечение структуры Word…');
  const result=await mammoth.convertToHtml({arrayBuffer:await file.arrayBuffer()},{externalFileAccess:false,convertImage:mammoth.images.imgElement(async()=>({src:'data:,',alt:'Изображение'}))});
  const turndown=new Turndown({headingStyle:'atx',bulletListMarker:'-',codeBlockStyle:'fenced'});turndown.use(gfm.gfm);
  // Avoid copying active links or image payloads to the generated Markdown.
  turndown.addRule('safeLink',{filter:'a',replacement(content,node){const raw=(node.getAttribute('href')||'').trim();return /^(https?:\/\/|mailto:|#)/i.test(raw)&&!/[\s<>]/.test(raw)?`[${content}](${raw.replace(/\(/g,'%28').replace(/\)/g,'%29')})`:content;}});
  let images=0;turndown.addRule('imagePlaceholder',{filter:'img',replacement(){images++;return '[Изображение]';}});
  progress(.8,'Формирование Markdown…');
  const markdown=turndown.turndown(result.value);const warnings=result.messages.map(m=>m.message);if(images)warnings.push(`Изображения (${images}) заменены текстовыми метками.`);
  if(!markdown.trim())throw new Error('Не удалось извлечь текст из DOCX.');return {markdown:finish(markdown),warnings:uniq(warnings)};
}
async function pdf(file,options,progress){
  const lib=await pdfEngine();const warnings=[];let worker=null,task=null,ocrReport=()=>{};const pages=[];
  try{
    progress(.02,'Открытие PDF…');task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:asset('pdfjs/cmaps/'),cMapPacked:true,standardFontDataUrl:asset('pdfjs/standard_fonts/'),isEvalSupported:false,enableXfa:false});
    task.onPassword=()=>{task.destroy().catch(()=>{});};
    const doc=await task.promise;
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);let canvas=null;
      try{
        const report=(f,msg)=>progress((n-1+f)/doc.numPages,`Страница ${n}/${doc.numPages}: ${msg}`);
        report(.02,'извлечение текста');const content=await page.getTextContent();const lines=groupLines(content.items);const layout=layoutMarkdown(lines,options);let text=layout.markdown;
        if(options.ocr==='always'||(options.ocr==='auto'&&text.replace(/\s/g,'').length<12)){
          try{
            report(.1,'подготовка OCR');ocrReport=m=>{if(m.status==='recognizing text')report(.35+.5*m.progress,`OCR ${Math.round(m.progress*100)}%`);};if(!worker){const tesseract=await script('ocr/tesseract.min.js','Tesseract');worker=await tesseract.createWorker(options.lang.split('+'),1,{workerPath:asset('ocr/worker.min.js'),corePath:asset('ocr/core/'),langPath:asset('ocr/lang/'),workerBlobURL:false,logger:m=>ocrReport(m)});}
            const base=page.getViewport({scale:1});const scale=Math.min(2.6,Math.sqrt(4_000_000/(base.width*base.height)),2400/Math.max(base.width,base.height));const viewport=page.getViewport({scale});canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
            await page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport}).promise;report(.35,'распознавание');const result=await worker.recognize(canvas);const ocrText=result.data.text.trim();if(ocrText){text=ocrText.split('\n').map(escapeMd).join('\n');if(result.data.confidence<65)warnings.push(`Страница ${n}: низкая уверенность OCR (${Math.round(result.data.confidence)}%).`);}else warnings.push(`Страница ${n}: OCR не обнаружил текст.`);
          }catch(e){warnings.push(`Страница ${n}: OCR не выполнен (${e.message||e}). Сохранён доступный текст.`);}
        }else if(layout.inferredTables)warnings.push(`Страница ${n}: таблицы восстановлены по координатам; проверьте колонки.`);
        if(!text.trim())warnings.push(`Страница ${n}: текст отсутствует.`);
        if(options.pages)pages.push(`<!-- Страница ${n} -->`);if(text.trim())pages.push(text);report(1,'готово');
      }finally{if(canvas){canvas.width=0;canvas.height=0;}page.cleanup();}
    }
    if(!pages.some(p=>!p.startsWith('<!--')))throw new Error('Текст не извлечён. '+(warnings[0]||'Попробуйте включить OCR.'));
    warnings.push('PDF: порядок чтения, заголовки и таблицы определяются приблизительно; сверьте важные данные с оригиналом.');return {markdown:finish(pages.join('\n\n')),warnings:uniq(warnings)};
  }catch(e){if(/password|destroyed/i.test(e.message||''))throw new Error('PDF защищён паролем. Снимите защиту перед конвертацией.');throw e;}finally{if(worker)await worker.terminate().catch(()=>{});if(task)await task.destroy().catch(()=>{});}
}
export async function convertDocument(file,options,progress=()=>{}){if(/\.docx$/i.test(file.name))return docx(file,progress);if(/\.pdf$/i.test(file.name))return pdf(file,options,progress);throw new Error('Поддерживаются PDF и DOCX. DOC сначала сохраните как DOCX.');}
export async function exportZip(items){const JSZip=await script('zip/jszip.min.js','JSZip');const zip=new JSZip();const used=new Set();for(const item of items){const stem=item.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+|[. ]+$/g,'')||'document';let name=stem+'.md',i=2;while(used.has(name.toLowerCase()))name=`${stem} (${i++}).md`;used.add(name.toLowerCase());zip.file(name,item.markdown);}return zip.generateAsync({type:'blob',compression:'DEFLATE'});}
export async function checkComponents(){try{const r=await fetch(asset('ready.json'),{cache:'no-cache'});if(!r.ok||!(await r.json()).ready)throw Error();return 'PDF, DOCX и OCR: компоненты подготовлены. DOC не поддерживается.';}catch{return 'Не найдена папка vendor. Перед публикацией запустите prepare-web.cmd.';}}
