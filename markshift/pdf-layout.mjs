// Pure layout functions: independent of the DOM and PDF.js.
export const escapeMd = text => String(text).replace(/[\\`*_\[\]<>|]/g, '\\$&');
const median = values => { const v = [...values].sort((a,b)=>a-b); return v.length ? v[Math.floor(v.length/2)] : 0; };
export function groupLines(items) {
  const tokens = items.filter(x=>typeof x.str==='string' && x.str.trim() && x.transform).map(x=>({text:x.str, x:x.transform[4], y:x.transform[5], w:Math.abs(x.width||0), h:Math.hypot(x.transform[2],x.transform[3])||Math.abs(x.height)||10})).sort((a,b)=>b.y-a.y||a.x-b.x);
  const lines=[];
  for(const t of tokens){let line=lines[lines.length-1];if(!line||Math.abs(line.y-t.y)>Math.max(2,Math.min(line.h,t.h)*.32)){line={y:t.y,h:t.h,tokens:[]};lines.push(line);}line.tokens.push(t);line.h=Math.max(line.h,t.h);}
  return lines.map(line=>{
    const ts=line.tokens.sort((a,b)=>a.x-b.x); const cells=[];let cell=null,end=0;
    for(const t of ts){const gap=t.x-end;if(!cell||gap>Math.max(12,line.h*1.6)){cell={x:t.x,text:t.text};cells.push(cell);}else{cell.text+=(gap>line.h*.12&&!/\s$/.test(cell.text)&&!/^\s/.test(t.text)?' ':'')+t.text;}end=Math.max(t.x+t.w,cell===cells[0]&&ts[0]===t?t.x+t.w:end);}
    return {...line,cells,text:cells.map(c=>c.text.trim()).join(' ').trim()};
  });
}
function compatible(a,b){return a.cells.length>=2&&a.cells.length===b.cells.length&&a.cells.every((c,i)=>Math.abs(c.x-b.cells[i].x)<Math.max(10,a.h));}
const tableRow = line => '| '+line.cells.map(c=>escapeMd(c.text.trim())).join(' | ')+' |';
export function layoutMarkdown(lines,{tables=true,headings=true}={}){
  const bodySize=median(lines.flatMap(l=>l.tokens.map(t=>t.h)))||10;const out=[];let inferredTables=0;
  for(let i=0;i<lines.length;){const l=lines[i];let j=i+1;if(tables&&l.cells.length>=2){while(j<lines.length&&compatible(l,lines[j])&&lines[j-1].y-lines[j].y<Math.max(bodySize*3,35))j++;}
    if(tables&&j-i>=3){out.push(tableRow(l),'| '+l.cells.map(()=> '---').join(' | ')+' |',...lines.slice(i+1,j).map(tableRow),'');inferredTables++;i=j;continue;}
    if(i>0&&lines[i-1].y-l.y>bodySize*1.65&&out.at(-1)!=='')out.push('');
    const text=escapeMd(l.text); if(headings&&l.h>bodySize*1.25&&l.text.length<140){out.push((l.h>bodySize*1.65?'# ':'## ')+text,'');}else if(/^[-•▪●]\s+/.test(l.text)){out.push('- '+escapeMd(l.text.replace(/^[-•▪●]\s+/,'')));}else{out.push(text);}i++;
  }
  return {markdown:out.join('\n').trim(),inferredTables};
}
