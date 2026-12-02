(async () => {
  const cl = window.claude;
  if(!cl?.use){ loadMsg=`<div class="empty">Abra este calendário pelo claude.ai para ver os eventos.</div>`; setStatus("err","Sem conexão com o calendário"); render(); return; }
  let downloads;
  [db,user,downloads] = await Promise.all([cl.use("db"),cl.use("user"),cl.use("downloads")]);
  if(downloads){ saveFile=(filename,data)=>downloads.save({filename,data}); $("csv").hidden=false; }
  if(!db){ loadMsg=`<div class="empty">Entre na sua conta do claude.ai para ver o calendário compartilhado.</div>`; setStatus("err","Calendário indisponível nesta visualização"); render(); return; }
  myId = user ? await user.id() : null;
  isOwner = user ? await user.isOwner() : false;
  const w = user ? await user.can("data.write") : null;
  canRequest = !isOwner && !!myId && w!==false;
  applyPerm();
  if(isOwner){
    db.collection("requests").onSnapshot(async snap=>{
      REQ = snap.docs.flatMap(d=>((d.data().items)||[]).map(x=>({...x,uid:d.id})));
      await refreshProfiles(); renderRequests();
    }, ()=>{});
  } else if(canRequest){
    db.doc("requests/"+myId).onSnapshot(snap=>{ MYREQ = (snap.exists && snap.data().items) || []; renderRequests(); }, ()=>{});
  }
  const timer = setTimeout(()=>{ if(!loaded){ loadMsg=`<div class="empty">Os eventos ainda não chegaram. Verifique a conexão; a página continua tentando.</div>`; setStatus("warn","Aguardando o servidor…"); render(); } else setStatus("warn","Pode estar desatualizado"); },10000);
  db.collection("events").onSnapshot(async snap=>{
    rebuild(snap.docs.map(d=>({id:d.id,...d.data()})));
    if(!snap.metadata.fromCache){ clearTimeout(timer); setStatus("", `Sincronizado · ${EV.length} eventos`); }
    loaded = true;
    if(!EV.length) loadMsg = `<div class="empty">Nenhum evento cadastrado ainda.</div>`;
    await refreshProfiles();
    renderAll();
  }, err=>{ clearTimeout(timer); setStatus("err","Conexão perdida. Recarregue a página."); if(!loaded){ loadMsg=`<div class="empty">Não foi possível carregar o calendário.</div>`; render(); } });
})();
