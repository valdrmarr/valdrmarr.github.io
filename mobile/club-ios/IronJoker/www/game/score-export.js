// The ledger is drawn locally at print resolution. No screenshots of the
// viewport, player hands, account identifiers or remote image services.
window.ScoreExport = (() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const W = 1440, L = 48, R = W-L, start = 176, column = (R-start)/4;
  const navy = "#142e50", blue = "#203f77", gold = "#93632a", muted = "#4d6075", red = "#9c3938";
  const serif = '"Cormorant Garamond", Georgia, serif';
  const sans = 'Inter, system-ui, sans-serif';
  let previous, activeURL, revision = 0;

  // Copy only information printed on the sheet, before waiting for fonts
  // or another online event. Preserve host-relative positions for guests.
  function snapshot(view) {
    const {phase, format, count, round, set, hostSeat, firstDealer, players, history} = view;
    return {
      phase, format, count, round, set, hostSeat, firstDealer,
      players:players.map(({name,bid,won,points}) => ({name,bid,won,points})),
      history:history.map(deal=>{
        const {round,set,trump,players,premium}=deal;
        return {round,set,trump,jokerCounts:JokerGame.jokerCounts(deal).slice(),
          players:players.map(({bid,won,delta,points})=>({bid,won,delta,points})),
          premium:premium && {winner:premium.winner,cutter:premium.cutter,bonus:premium.bonus,
            cuts:premium.cuts.map(({seat,round})=>({seat,round}))}
        };
      })
    };
  }
  function draw(view, date) {
    const pairs = view.format === "pairs", final = view.phase === "end";
    const order = GameScoreSheet.columnOrder(view);
    const names = view.players.map(p=>p.name);
    const center = i => start + (i+.5)*column;
    const teamName = i => names[order[i]] + " + " + names[order[i+2]];
    const groupHeight = 62 + 4*54 + 2*44 + (pairs ? 44 : 0) + 10;
    const rankHeight = view.history.length ? 172 : 0;
    const H = 306 + 5*groupHeight + 238 + rankHeight + (pairs ? 84 : 0);
    const canvas = document.createElement("canvas");
    canvas.width=W; canvas.height=H;
    const ctx = canvas.getContext("2d",{alpha:false});
    if(!ctx) throw Error("Canvas unavailable");
    ctx.textBaseline="middle";
    function label(value,x,y,size,weight=550,color=navy,align="center",max=column-16,family=sans) {
      ctx.font=weight+" "+size+"px "+family;
      ctx.fillStyle=color;
      ctx.textAlign=align;
      ctx.fillText(String(value),x,y,max);
    }
    function rule(x,y,u,v,tone="#7d879b80",width=1.5) {
      ctx.strokeStyle=tone; ctx.lineWidth=width; ctx.beginPath();
      ctx.moveTo(x,y); ctx.lineTo(u,v); ctx.stroke();
    }
    function band(y,h,fill) {
      ctx.fillStyle=fill; ctx.fillRect(L,y,R-L,h);
    }
    function jokerDots(x,y,count) {
      ctx.fillStyle=blue;
      for(let i=0;i<count;i++) {
        ctx.beginPath();
        ctx.arc(x,y+(i-(count-1)/2)*15,5,0,Math.PI*2);
        ctx.fill();
      }
    }
    function name(value,x,y,size,max,color=navy) {
      ctx.font="650 "+size+"px "+sans;
      if(ctx.measureText(value).width<=max*1.12) return label(value,x,y,size,650,color,"center",max);
      const chars=Array.from(value);
      const mid=Math.ceil(chars.length/2);
      let cut=chars.indexOf(" ",Math.floor(chars.length*.35));
      if(cut===-1 || cut>chars.length*.65) cut=mid;
      label(chars.slice(0,cut).join("").trim(),x,y-13,23,650,color,"center",max);
      label(chars.slice(cut).join("").trim(),x,y+13,23,650,color,"center",max);
    }
    // Reuse the game's pen paths, retaining the score sheet's handwriting.
    const pen = document.createElement("span");
    function number(value,x,y,height,max,color=blue,seed=0) {
      const printed=String(value).replace("-","−");
      if(window.Path2D) {
        GameScoreSheet.ink(pen,printed,seed);
        const svg=pen.querySelector("svg");
        if(svg?.viewBox?.baseVal.width && svg.firstElementChild?.transform?.baseVal?.consolidate) {
          const width=svg.viewBox.baseVal.width;
          const scale=Math.min(height/22,max/width);
          ctx.save();
          ctx.translate(x-width*scale/2,y-10*scale);
          ctx.scale(scale,scale);
          ctx.strokeStyle=color; ctx.lineWidth=1.55; ctx.lineCap=ctx.lineJoin="round";
          for (const glyph of svg.children) {
            const m=glyph.transform.baseVal.consolidate().matrix;
            ctx.save(); ctx.transform(m.a,m.b,m.c,m.d,m.e,m.f);
            ctx.stroke(new Path2D(glyph.getAttribute("d"))); ctx.restore();
          }
          ctx.restore();
          return;
        }
      }
      label(printed,x,y,height*.78,600,color,"center",max);
    }
    const paper=ctx.createLinearGradient(0,0,W,H*.33);
    paper.addColorStop(0,"#ecdec1"); paper.addColorStop(.38,"#fffaed");
    paper.addColorStop(.7,"#fbf5e5"); paper.addColorStop(1,"#f1e5cc");
    ctx.fillStyle=paper; ctx.fillRect(0,0,W,H);
    ctx.strokeStyle="#b28b52"; ctx.lineWidth=2;
    ctx.strokeRect(22,22,W-44,H-44);
    ctx.lineWidth=1; ctx.strokeRect(29,29,W-58,H-58);
    for(const x of [25,W-25]) for(const y of [25,H-25]) {
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);ctx.fillStyle=gold;ctx.fillRect(-6,-6,12,12);ctx.restore();
    }
    label("♠   ИРОН ДЖОКЕР",L+5,64,24,750,gold,"left",335);
    rule(L+263,63,R-560,63,"#b28b52",1.5);
    label((pairs?"ПАРА НА ПАРУ":"КАЖДЫЙ ЗА СЕБЯ")+"    ·    "+(view.count || 9)+" КАРТ",R-5,64,22,650,gold,"right",540);
    label("Лист счёта",L,125,78,700,navy,"left",640,serif);
    label((final?"Партия завершена":"Сыграно сдач")+"   ·   "+view.history.length+" / 20",R-4,109,29,650,navy,"right",628);
    label("Сохранено "+date.toLocaleDateString("ru-RU")+"  ·  "+date.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}),R-4,148,23,500,muted,"right",575);

    band(181,114,"#1b3853");
    label("Сдача",112,217,25,650,"#fff9e6", "center",116);
    label("Козырь",112,272,19,600,"#e8c890");
    order.forEach((seat,i)=>{
      const x=start+i*column;
      name(names[seat],center(i),217,30,column-20,"#fff9e6");
      rule(x,190,x,287,"#efe3c544");
      for(const [text,offset] of [["Заказ",43],["Взято",128],["Очки",237]])
        label(text,x+offset,272,20,600,"#e8c890");
    });
    rule(L+9,251,R-9,251,"#efe3c555");
    let y=302, previousTotals=[0,0,0,0];
    for(let n=1;n<=5;n++){
      const rows=view.history.filter(d=>d.set===n);
      const last=rows.at(-1), premium=last?.premium;
      band(y,62,"#b88d4830");
      label("0"+n,L+36,y+31,26,750,gold);
      rule(L+70,y+13,L+70,y+49,"#ba8d53");
      label(sets[n-1],L+92,y+30,39,700,navy,"left",530,serif);
      if(premium) {
        const bonus=premium.bonus==null?"":"   +"+premium.bonus;
        const split=premium.cutter!=null && premium.cutter!==premium.winner;
        label("Премия  ·  "+names[premium.winner]+bonus,R-15,y+(split?18:32),24,700,gold,"right",700);
        if(split) label((premium.cuts.length?"Вычёркивает":"Право вычеркнуть")+"  ·  "+names[premium.cutter],R-15,y+45,20,550,navy,"right",700);
      }
      y+=62;
      const body=y;
      for(let j=0;j<4;j++){
        const round=(n-1)*4+j;
        const row=rows.find(d=>d.round===round);
        const live=!row && view.round===round && view.phase!=="lottery";
        if(live) band(y,54,"#e8c36548");
        else if(j%2===0) band(y,54,"#ffffff40");
        rule(L,y,R,y);
        label(j+1,L+30,y+27,24,600,row||live?navy:muted);
        if(row) {
          const symbol=row.trump==null?"БК":TableSuits.signs[row.trump];
          label(symbol,L+86,y+28,row.trump==null?21:33,600,[1,3].includes(row.trump)?red:navy);
        }
        order.forEach((seat,i)=>{
          const p=row?row.players[seat]:live?view.players[seat]:null;
          if(!p) return;
          const x=start+i*column, seed=round*4+i;
          if(p.bid!=null) number(p.bid || "—",x+43,y+27,38,70,blue,seed);
          if(row || p.bid!=null) number(p.won,x+128,y+27,36,70,muted,seed+1);
          if(!row) return;
          const cut=premium?.cuts.some(item=>item.seat===seat && item.round===round);
          const bonus=row.premium?.winner===seat && row.premium.bonus;
          number(p.delta,x+237,y+(bonus?18:27),bonus?32:38,118,p.delta<0?red:blue,seed+2);
          if(cut) rule(x+185,y+37,x+289,y+17,red,4);
          if(bonus) label((p.delta-bonus)+" + "+bonus,x+237,y+44,17,700,gold,"center",120);
        });
        y+=54;
      }
      for(let i=0;i<4;i++){
        const x=start+i*column;
        rule(x+85,body,x+85,y,"#35478489",1.7);
        rule(x+170,body,x+170,y,"#6e82a347",1.3);
        for(const deal of rows) {
          const count=deal.jokerCounts[order[i]];
          if(count) jokerDots(x+85,body+54*(deal.round%4)+27,count);
        }
      }
      const totals=last?.players.map(p=>p.points);
      const subtotal=totals?.map((t,i)=>t-previousTotals[i]);
      rule(L,y,R,y,muted,1.8);
      for(const [caption,points,color] of [["Пулька",subtotal,muted],["Всего",totals,navy]]){
        band(y,44,caption==="Всего"?"#25466517":"#25466509");
        label(caption,L+64,y+22,21,650,color);
        if(points) order.forEach((seat,i)=>label(String(points[seat]).replace("-","−"),center(i),y+23,28,680,color));
        y+=44;
      }
      for(let i=0;i<4;i++) rule(start+i*column,body,start+i*column,y,"#697c9890",1.7);
      if(pairs) {
        band(y,44,"#34674d14");
        for(let i=0;i<2;i++){
          const x=start+i*column*2;
          const sum=t=>t[order[i]]+t[order[i+2]];
          rule(x,y,x,y+44);
          label("Пара "+(i+1),x+18,y+22,21,700,"#2b5b54","left",100);
          if(totals) label("Пулька  "+sum(subtotal)+"     ·     Всего  "+sum(totals),x+column*2-18,y+22,22,650,"#204e49","right",466);
        }
        y+=44;
      }
      if(totals) previousTotals=totals;
      rule(L,y,R,y);
      y+=10;
    }
    const ranking=GameScoreSheet.placeOrder(view);
    label("Игрок",L+64,y+35,22,600,muted);
    label("Очки",L+64,y+84,22,600,muted);
    order.forEach((seat,i)=>{
      const x=center(i),place=ranking.indexOf(seat)+1;
      rule(x-column/2,y-10,x-column/2,y+106,"#35478489",1.7);
      name(names[seat],x,y+35,27,column-20,navy);
      label(view.players[seat].points,x,y+84,32,700,blue);
      if(!rankHeight) return;
      if(!window.Path2D) {
        label(["I","II","III","IV"][place-1],x,y+208,112,600,blue,"center",218,serif);
        return;
      }
      const mark=GameScoreSheet.rankMark(place);
      const box=mark.viewBox.baseVal;
      const scale=rankHeight/box.height;
      ctx.save();
      ctx.translate(x-box.width*scale/2,y+107);
      ctx.scale(scale,scale);
      ctx.fillStyle=blue;
      for(const path of mark.children) ctx.fill(new Path2D(path.getAttribute("d")),"evenodd");
      ctx.restore();
    });
    y+=124+rankHeight;
    if(pairs) {
      band(y,84,"#34674d19");
      const scores=[0,1].map(i=>view.players[order[i]].points+view.players[order[i+2]].points);
      scores.forEach((points,i)=>{
        const x=L+(R-L)*(i+.5)/2;
        label("Пара "+(i+1)+"   ·   "+points+" очк."+(final && points>scores[1-i]?"   ·   Победа":""),x,y+21,24,700,"#204e49");
        label(teamName(i),x,y+58,23,600,navy,"center",(R-L)/2-36);
      });
      y+=84;
    }
    label("—   Пас      ·      БК   Без козыря      ·      Зачёркнутые очки вычтены      ·      Все суммы в очках",W/2,y+48,22,550,muted,"center",R-L-20);
    return canvas;
  }

  function remember(view) {
    previous=view ? snapshot(view) : null;
    byId("sheet-previous").hidden=!previous;
  }
  function clean() {
    revision++;
    if(activeURL) URL.revokeObjectURL(activeURL);
    activeURL=null;
    byId("sheet-image").removeAttribute("src");
    byId("sheet-png").removeAttribute("href");
    byId("sheet-share").onclick=null;
  }
  async function open(view) {
    if(!view) return;
    const data=snapshot(view), date=new Date();
    const modal=byId("sheet-export"), image=byId("sheet-image"), link=byId("sheet-png"), share=byId("sheet-share"), note=byId("sheet-export-note");
    clean();
    const key=revision;
    link.hidden=share.hidden=image.hidden=true;
    note.textContent="Готовим лист…";
    if(!modal.open) modal.showModal();
    try {
      if(document.fonts) await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,700))]);
      if(key!==revision) return;
      const canvas=draw(data,date);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      canvas.width=canvas.height=1;
      if(key!==revision) return;
      if(!blob) throw Error("PNG unavailable");
      const stamp=date.getFullYear()+"-"+[date.getMonth()+1,date.getDate()].map(x=>String(x).padStart(2,"0")).join("-")+"-"+date.toTimeString().slice(0,8).replace(/:/g,"");
      const filename="iron-joker-"+stamp+".png";
      image.src=link.href=activeURL=URL.createObjectURL(blob);
      link.download=filename;
      image.hidden=link.hidden=false;
      note.textContent="Весь лист в одном изображении";
      if(navigator.maxTouchPoints) note.textContent="Можно удержать изображение, чтобы сохранить его.";
      if(navigator.share && navigator.canShare && window.File) {
        const payload={files:[new File([blob],filename,{type:"image/png"})]};
        if(navigator.canShare(payload)) {
          share.hidden=false;
          share.onclick=async()=>{
            try { await navigator.share(payload); }
            catch(err) { if(err.name!=="AbortError" && key===revision) note.textContent="Выберите «Скачать PNG» или удерживайте изображение."; }
          };
        }
      }
    } catch(error) {
      if(key===revision && !activeURL) note.textContent="Не удалось создать изображение. Закройте окно и попробуйте ещё раз.";
    }
  }

  const sheet=byId("sheet"), head=sheet.querySelector(".modal-head");
  const save=document.createElement("button");
  save.id="sheet-download";
  save.type="button";
  save.title="Скачать лист счёта";
  save.setAttribute("aria-label",save.title);
  save.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>';
  save.onclick=()=>open(displayedState || state);
  head.querySelector(".close").before(save);
  const old=document.createElement("button");
  old.id="sheet-previous"; old.type="button"; old.hidden=true;
  old.textContent="Скачать прошлую партию";
  old.onclick=()=>open(previous);
  byId("sheet-scroll").before(old);
  const modal=document.createElement("dialog");
  modal.id="sheet-export";
  modal.setAttribute("aria-labelledby","sheet-export-title");
  modal.innerHTML='<div class="modal-head"><h2 id="sheet-export-title">Лист счёта</h2><button class="close" type="button" aria-label="Закрыть изображение" autofocus><svg><use href="#i-close"/></svg></button></div>'+
    '<img id="sheet-image" alt="Лист счёта всех пяти пулек" hidden>'+
    '<p role="status" id="sheet-export-note"></p><div class="export-actions"><a id="sheet-png" hidden>Скачать PNG</a><button type="button" id="sheet-share" hidden>Поделиться</button></div>';
  modal.querySelector(".close").onclick=()=>modal.close();
  modal.addEventListener("close",()=>{ if(!modal.open) clean(); });
  modal.addEventListener("click",event=>{
    if(event.target!==modal) return;
    const r=modal.getBoundingClientRect();
    if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) modal.close();
  });
  document.body.append(modal);
  return Object.freeze({remember,open});
})();
