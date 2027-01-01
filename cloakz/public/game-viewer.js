window.gameViewer = function({screens,cards,entry,steps,release,availability,film}) {
 const $ = selector => document.querySelector(selector);
 const modal=$('dialog'), content=$('#content');
 let mode, index, first=0, perPage=0;
 function renderShots(){
   perPage=getComputedStyle($('.shots')).gridTemplateColumns.split(' ').length;
   first=Math.floor(first/perPage)*perPage;
   const tiles=screens.slice(first,first+perPage).map(([image,title,alt],i)=>{
     const el=document.createElement('button');
     el.className='shot';el.setAttribute('aria-label','Enlarge '+title);
     el.innerHTML='<img src="assets/'+image+'.webp" alt="'+alt+'" width="1440" height="810">';
     el.onclick=()=>show('gallery',first+i);
     return el;
   });
   $('.shots').replaceChildren(...tiles);
   $('#range').textContent=String(first/perPage+1).padStart(2,'0')+' / '+String(screens.length/perPage).padStart(2,'0');
 }
 function slide(delta) {
   first=(first+perPage*delta+screens.length)%screens.length;
   renderShots();
 }
 function install(){
   content.innerHTML='<h2 id="modal-title">Install guide</h2><p></p>';
   $('dialog p').textContent=availability.textContent;
   if(!release)return;
   content.insertAdjacentHTML('beforeend','<ol>'+steps+'</ol>'+
    '<details><summary>Verify the download</summary><p>Run <strong>Get-FileHash</strong> in PowerShell with the downloaded file path. Compare its SHA-256 value with the one below.</p><code></code><button class="copy">Copy SHA-256</button></details>');
   $('dialog code').textContent=release.sha256;
   $('.copy').onclick=async function(){
     try {await navigator.clipboard.writeText(release.sha256);this.textContent='Copied';}
     catch {const range=document.createRange();range.selectNodeContents($('dialog code'));getSelection().removeAllRanges();getSelection().addRange(range);this.textContent='Selected — copy the highlighted text';}
   };
 }
 function show(type,n=0) {
   mode=type;modal.className=type;
   const list=mode==='gallery'?screens:cards;
   index=(n+list.length)%list.length;
   const [a,b,c]=list[index];
   if(mode==='film'&&film){
    content.innerHTML=film;
   }else if(mode==='install')install();
   else {
    content.innerHTML=mode==='gallery' ? '<img src="assets/'+a+'.webp" alt="'+c+'"><h2 id="modal-title">'+b+'</h2>' :
     entry(a,b,c);
    $('#count').textContent=(index+1)+' / '+list.length;
   }
   if(!modal.open)modal.showModal();
   modal.querySelectorAll('video').forEach(video=>video.play().catch(()=>{}));
   modal.scrollTop=0;
 }
 if(film)$('#movie').onclick=()=>show('film');
 modal.addEventListener('close',()=>{if(mode==='film')content.replaceChildren()});
 $('#install').onclick=()=>show('install');
 document.querySelectorAll('[data-card]').forEach(el=>el.onclick=()=>show('cards',Number(el.dataset.card)));
 $('.close').onclick=()=>modal.close();
 modal.onclick=e=>{if(e.target!==modal)return;
   const bounds=modal.getBoundingClientRect();
   if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)modal.close();};
 modal.onkeydown=e=>{
   if(mode==='install'||mode==='film')return;
   if(e.key==='ArrowRight')show(mode,index+1);
   if(e.key==='ArrowLeft')show(mode,index-1);
 };
 for(const [direction,delta] of [['prev',-1],['next',1]]) {
   $('#gallery .'+direction).onclick=()=>slide(delta);
   $('dialog .'+direction).onclick=()=>show(mode,index+delta);
 }
 window.addEventListener('resize',()=>{
   if(perPage!==getComputedStyle($('.shots')).gridTemplateColumns.split(' ').length)renderShots();
 });
 renderShots();
};
