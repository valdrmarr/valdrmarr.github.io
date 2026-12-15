"use strict";
(() => {
  const form=document.querySelector("form"), button=form.querySelector("button");
  const field=document.querySelector("#key"), status=document.querySelector("#status");
  const send=async data=>{
    const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),12000);
    try {
      const r=await fetch("https://iron-joker-playtest.vesternblack.workers.dev/api/profile",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),
        redirect:"error",cache:"no-store",credentials:"omit",signal:ctrl.signal
      });
      if(!r.ok)throw Error(String(r.status));
      return await r.json();
    } finally {clearTimeout(timer);}
  };
  button.disabled=false;
  form.addEventListener("submit",async e=>{
    e.preventDefault();
    if(button.disabled || !form.reportValidity())return;
    const key=field.value.trim();
    if(!/^IJ[A-F0-9]{32}$/.test(key.toUpperCase().replace(/[-\s]/g,""))) {
      status.textContent="Проверьте ключ. После IJ должно быть 32 символа без учёта дефисов.";
      return;
    }
    button.disabled=true;
    status.textContent="Проверяем ключ…";
    let session;
    try {
      ({session}=await send({op:"login",key}));
      if(!session || !(await send({op:"delete",key,session})).ok)throw Error();
      form.reset();
      form.hidden=true;
      status.textContent="Профиль удалён. Сеансы завершены на всех устройствах.";
    } catch (error) {
      if(session)await send({op:"logout",session}).catch(()=>{});
      status.textContent=error.message==="403"?"Проверьте ключ. Возможно, профиль уже удалён.":
        "Сервер не подтвердил удаление. Проверьте подключение и повторите попытку позже.";
    } finally {
      field.value="";
      button.disabled=false;
      status.focus();
    }
  });
})();
